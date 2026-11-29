"""Pages, navigation, nutrition maths, image validation and the analyze endpoint."""

from __future__ import annotations

import base64
import re

import pytest
from fastapi.testclient import TestClient
from PIL import Image
import io

from app.main import create_app
from app.services.food_recognition import FOOD_PROMPTS, ModelUnavailableError
from app.services.nutrition_service import InvalidServingError, NutritionDataError, NutritionService
from tests.conftest import FakeRecognizer, image_bytes, make_result, make_settings, upload

PAGES = ["/", "/analyzer", "/dashboard", "/history", "/profile", "/settings"]


# ------------------------------------------------------------------ pages & navigation
@pytest.mark.parametrize("path", PAGES)
def test_pages_load(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    assert "Smart Food Analyzer" in response.text


def test_every_internal_link_and_asset_resolves(client):
    """No broken navigation: every local href/src on every page returns 200."""
    seen = set()
    for page in PAGES:
        html = client.get(page).text
        for ref in re.findall(r'(?:href|src)="(/[^"#]*)', html):
            if ref in seen or ref.startswith("/api/account/export"):
                continue
            seen.add(ref)
            assert client.get(ref).status_code == 200, f"{ref} (linked from {page}) is broken"
    assert {"/analyzer", "/dashboard", "/history", "/profile", "/settings", "/static/css/app.css"} <= seen


def test_home_start_button_opens_analyzer(client):
    assert 'href="/analyzer"' in client.get("/").text
    assert client.get("/analyzer").status_code == 200


def test_home_lists_real_supported_foods(client):
    html = client.get("/").text
    assert "Recognises 21 foods" in html and "Fried Rice" in html and "Upma" in html


def test_health(client):
    body = client.get("/health").json()
    assert body["status"] == "ok" and body["database"] is True and body["model"]["ready"] is True


def test_health_degraded_when_model_missing(settings, recognizer):
    recognizer.ready = False
    with TestClient(create_app(settings, recognizer)) as c:
        assert c.get("/health").json()["status"] == "degraded"


def test_no_hardcoded_ip_or_localstorage_meal_data_in_frontend(client):
    import pathlib
    root = pathlib.Path(__file__).resolve().parent.parent / "app"
    text = "".join(p.read_text(encoding="utf-8") for p in list((root / "static/js").glob("*.js")) +
                   list((root / "templates").glob("*.html")))
    assert not re.search(r"\b(?:\d{1,3}\.){3}\d{1,3}:\d+", text)
    assert "localStorage.setItem(\"meals\"" not in text and "mealHistory" not in text


# ------------------------------------------------------------------ nutrition
def test_all_supported_foods_loaded_and_prompted(client):
    foods = client.get("/api/foods").json()
    keys = [f["key"] for f in foods["foods"]]
    assert foods["basis_g"] == 100 and len(keys) == 21
    for key in keys:
        assert len(FOOD_PROMPTS[key]) >= 2, f"{key} needs several prompts"


def test_serving_scaling(client):
    n = client.get("/api/nutrition", params={"food": "rice", "grams": 250}).json()
    assert n["calories"] == 325.0 and n["protein_g"] == 5.0 and n["carbs_g"] == 70.0 and n["fat_g"] == 0.0
    assert n["is_estimate"] is True
    half = client.get("/api/nutrition", params={"food": "grilled_chicken", "grams": 50}).json()
    assert (half["calories"], half["protein_g"]) == (82.5, 15.5)


@pytest.mark.parametrize("grams", [0, 1, -5, 5000])
def test_invalid_serving_rejected(client, grams):
    assert client.get("/api/nutrition", params={"food": "rice", "grams": grams}).status_code == 422


def test_unknown_food_is_404_not_invented(client):
    assert client.get("/api/nutrition", params={"food": "dragonfruit_tart", "grams": 100}).status_code == 404


def test_nutrition_csv_validation(tmp_path):
    def write(text):
        path = tmp_path / "n.csv"
        path.write_text(text)
        return path
    with pytest.raises(NutritionDataError, match="missing columns"):
        NutritionService(write("food,calories\npizza,1\n"))
    with pytest.raises(NutritionDataError, match="duplicate"):
        NutritionService(write("food,calories,protein,fat,carbs\na,1,1,1,1\na,1,1,1,1\n"))
    with pytest.raises(NutritionDataError, match="negative"):
        NutritionService(write("food,calories,protein,fat,carbs\na,-1,1,1,1\n"))
    with pytest.raises(NutritionDataError, match="non-numeric"):
        NutritionService(write("food,calories,protein,fat,carbs\na,x,1,1,1\n"))
    with pytest.raises(NutritionDataError, match="not found"):
        NutritionService(tmp_path / "missing.csv")
    svc = NutritionService(write("food,calories,protein,fat,carbs\nfried_rice,200,4,8,28\n"))
    assert svc.scale("fried_rice", 50).calories == 100.0
    with pytest.raises(InvalidServingError):
        svc.scale("fried_rice", float("nan"))


# ------------------------------------------------------------------ analyze: success paths
@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP"])
def test_analyze_valid_formats(client, recognizer, fmt):
    response = upload(client, fmt=fmt)
    assert response.status_code == 200
    body = response.json()
    assert body["supported"] is True and body["is_ai_prediction"] is True
    assert body["predictions"][0]["food_key"] == "pizza" and len(body["predictions"]) == 3
    assert body["nutrition"]["calories"] == 266.0 and body["nutrition"]["is_estimate"] is True
    assert re.fullmatch(r"[0-9a-f]{32}", body["image_token"])
    assert recognizer.calls == 1


def test_rgba_png_is_flattened(client):
    buffer = io.BytesIO()
    Image.new("RGBA", (64, 64), (255, 0, 0, 0)).save(buffer, format="PNG")
    assert upload(client, data=buffer.getvalue(), fmt="PNG").status_code == 200


def test_low_confidence_message(client, recognizer):
    recognizer.result = make_result(score=0.3, low=True)
    body = upload(client).json()
    assert body["low_confidence"] is True and "not confident" in body["message"]


def test_unsupported_image_handled(client, recognizer):
    recognizer.result = make_result(score=0.2, supported=False, low=True, rejection="a person")
    body = upload(client).json()
    assert body["supported"] is False and body["nutrition"] is None
    assert "supported foods" in body["message"] and "a person" in body["message"]


# ------------------------------------------------------------------ analyze: failure paths
def test_non_image_with_image_mime_rejected(client):
    r = upload(client, data=b"this is just text, not an image", fmt="JPEG")
    assert r.status_code == 422 and "not a valid image" in r.json()["detail"]


def test_wrong_mime_rejected(client):
    assert upload(client, mime="application/pdf").status_code == 415
    assert upload(client, mime="text/plain").status_code == 415


def test_gif_rejected(client):
    assert upload(client, fmt="GIF").status_code == 415


def test_empty_file_rejected(client):
    assert upload(client, data=b"").status_code == 400


def test_truncated_image_rejected_without_crash(client):
    data = image_bytes()
    r = upload(client, data=data[: len(data) // 3])
    assert r.status_code == 422
    assert client.get("/health").status_code == 200  # the server is still fine


def test_image_with_wrong_content_for_mime(client):
    # A PNG declared as JPEG is still a valid image: content decides, not the header.
    assert upload(client, data=image_bytes("PNG"), mime="image/jpeg").status_code == 200


def test_oversized_upload_rejected(tmp_path, recognizer):
    settings = make_settings(tmp_path, max_upload_mb=0.02)
    import os
    noise = Image.frombytes("RGB", (200, 200), os.urandom(200 * 200 * 3))
    buf = io.BytesIO()
    noise.save(buf, format="PNG")
    assert len(buf.getvalue()) > 0.02 * 1024 * 1024
    with TestClient(create_app(settings, recognizer)) as c:
        r = upload(c, data=buf.getvalue(), fmt="PNG")
        assert r.status_code == 413 and "too large" in r.json()["detail"]


def test_huge_dimensions_rejected(tmp_path, recognizer):
    settings = make_settings(tmp_path, max_image_pixels=10_000)
    with TestClient(create_app(settings, recognizer)) as c:
        r = upload(c, data=image_bytes(size=(400, 400)))
        assert r.status_code == 413 and "dimensions" in r.json()["detail"]


def test_tiny_image_rejected(client):
    assert upload(client, data=image_bytes(size=(4, 4))).status_code == 422


def test_model_not_loaded_returns_503(client, recognizer):
    recognizer.ready = False
    r = upload(client)
    assert r.status_code == 503 and "not loaded" in r.json()["detail"]


def test_unexpected_recognizer_error_returns_500_and_app_survives(client, recognizer):
    recognizer.error = RuntimeError("boom")
    assert upload(client).status_code == 500
    recognizer.error = ModelUnavailableError("gone")
    assert upload(client).status_code == 503
    recognizer.error = None
    assert upload(client).status_code == 200


def test_missing_file_field_is_422(client):
    r = client.post("/api/analyze")
    assert r.status_code == 422 and isinstance(r.json()["detail"], str)


# ------------------------------------------------------------------ security
def test_security_headers(client):
    r = client.get("/")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "default-src 'self'" in r.headers["content-security-policy"]
    assert client.get("/api/foods").headers["cache-control"] == "no-store"


def test_basic_auth_gate(tmp_path, recognizer):
    settings = make_settings(tmp_path, basic_auth_user="me", basic_auth_password="s3cret")
    with TestClient(create_app(settings, recognizer)) as c:
        assert c.get("/").status_code == 401
        assert c.get("/health").status_code == 200  # platform health checks stay open
        good = base64.b64encode(b"me:s3cret").decode()
        bad = base64.b64encode(b"me:wrong").decode()
        assert c.get("/", headers={"Authorization": f"Basic {good}"}).status_code == 200
        assert c.get("/", headers={"Authorization": f"Basic {bad}"}).status_code == 401
        assert c.get("/", headers={"Authorization": "Basic !!!"}).status_code == 401


def test_cors_same_origin_by_default_and_no_wildcard(tmp_path, recognizer):
    origin = {"Origin": "https://evil.example"}
    with TestClient(create_app(make_settings(tmp_path / "a"), recognizer)) as c:
        assert "access-control-allow-origin" not in c.get("/api/foods", headers=origin).headers
    wild = make_settings(tmp_path / "b", cors_origins="*")
    assert wild.cors_origin_list == []
    with TestClient(create_app(wild, recognizer)) as c:
        assert "access-control-allow-origin" not in c.get("/api/foods", headers=origin).headers
    allowed = make_settings(tmp_path / "c", cors_origins="https://app.example")
    with TestClient(create_app(allowed, recognizer)) as c:
        r = c.get("/api/foods", headers={"Origin": "https://app.example"})
        assert r.headers["access-control-allow-origin"] == "https://app.example"

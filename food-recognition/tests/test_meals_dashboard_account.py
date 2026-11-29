"""Meals CRUD, history filters, dashboard maths, profile/settings and persistence across restarts."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Meal
from app.utils.timeutil import day_bounds_utc, resolve_tz
from tests.conftest import FakeRecognizer, image_bytes, make_result, make_settings, upload

UTC = timezone.utc


def save(client, food="pizza", grams=100, **extra):
    payload = {"food_key": food, "serving_weight_g": grams, **extra}
    response = client.post("/api/meals", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def insert_meal(client, food_key, calories, created_at, protein=0.0, carbs=0.0, fat=0.0, grams=100.0):
    with client.app.state.session_factory() as db:
        db.add(Meal(user_id=1, food_key=food_key, food_name=food_key.replace("_", " ").title(),
                    serving_weight_g=grams, calories=calories, protein_g=protein, carbs_g=carbs, fat_g=fat,
                    created_at=created_at))
        db.commit()


# ------------------------------------------------------------------ create / read
def test_save_meal_scales_nutrition_and_keeps_photo(client, analyze_token):
    result = save(client, "pizza", 150, predicted_food_key="pizza", confidence=0.82,
                  image_token=analyze_token["image_token"])
    meal = result["meal"]
    assert meal["calories"] == 399.0 and meal["protein_g"] == 16.5 and meal["carbs_g"] == 49.5 and meal["fat_g"] == 15.0
    assert meal["serving_weight_g"] == 150 and meal["user_corrected"] is False and meal["confidence"] == 0.82
    assert meal["image_url"].startswith("/uploads/meals/")
    assert client.get(meal["image_url"]).status_code == 200
    assert result["today_calories"] == 399.0


def test_manual_correction_is_recorded(client):
    meal = save(client, "biryani", 200, predicted_food_key="fried_rice", confidence=0.4)["meal"]
    assert meal["user_corrected"] is True and meal["predicted_food_key"] == "fried_rice"
    assert meal["food_name"] == "Biryani" and meal["calories"] == 584.0


def test_save_validation(client):
    assert client.post("/api/meals", json={"food_key": "nope", "serving_weight_g": 100}).status_code == 422
    assert client.post("/api/meals", json={"food_key": "rice", "serving_weight_g": 0}).status_code == 422
    assert client.post("/api/meals", json={"food_key": "rice", "serving_weight_g": 99999}).status_code == 422
    assert client.post("/api/meals", json={"food_key": "rice", "serving_weight_g": 100, "confidence": 3}).status_code == 422
    assert client.post("/api/meals", json={"serving_weight_g": 100}).status_code == 422
    assert client.get("/api/meals").json()["total"] == 0


def test_bad_or_malicious_image_token_is_ignored(client):
    for token in ("../../etc/passwd", "x" * 32, "A" * 32, "0" * 32):
        meal = save(client, "rice", 100, image_token=token)["meal"]
        assert meal["image_url"] is None


def test_image_token_is_single_use(client, analyze_token):
    token = analyze_token["image_token"]
    assert save(client, "rice", 100, image_token=token)["meal"]["image_url"]
    assert save(client, "rice", 100, image_token=token)["meal"]["image_url"] is None


def test_get_meal_and_404(client):
    meal_id = save(client)["meal"]["id"]
    assert client.get(f"/api/meals/{meal_id}").json()["food_key"] == "pizza"
    assert client.get("/api/meals/9999").status_code == 404
    assert client.get("/api/meals/abc").status_code == 422


# ------------------------------------------------------------------ update / delete
def test_update_recomputes_and_flags_correction(client):
    meal = save(client, "rice", 100, predicted_food_key="rice", confidence=0.9)["meal"]
    updated = client.put(f"/api/meals/{meal['id']}", json={"serving_weight_g": 300}).json()
    assert updated["calories"] == 390.0 and updated["user_corrected"] is False
    changed = client.put(f"/api/meals/{meal['id']}", json={"food_key": "naan"}).json()
    assert changed["food_name"] == "Naan" and changed["calories"] == 786.0 and changed["user_corrected"] is True
    back = client.put(f"/api/meals/{meal['id']}", json={"food_key": "rice"}).json()
    assert back["user_corrected"] is False
    assert client.put(f"/api/meals/{meal['id']}", json={"food_key": "zzz"}).status_code == 422
    assert client.put(f"/api/meals/{meal['id']}", json={"serving_weight_g": -1}).status_code == 422
    assert client.put("/api/meals/9999", json={"serving_weight_g": 100}).status_code == 404
    assert client.get(f"/api/meals/{meal['id']}").json()["calories"] == back["calories"]


def test_delete_removes_row_and_photo(client, analyze_token, settings):
    meal = save(client, "pizza", 100, image_token=analyze_token["image_token"])["meal"]
    stored = settings.upload_dir / meal["image_url"].removeprefix("/uploads/")
    assert stored.is_file()
    assert client.delete(f"/api/meals/{meal['id']}").status_code == 204
    assert not stored.exists()
    assert client.get(f"/api/meals/{meal['id']}").status_code == 404
    assert client.delete(f"/api/meals/{meal['id']}").status_code == 404


def test_clear_history_needs_confirmation(client):
    for _ in range(3):
        save(client)
    assert client.delete("/api/meals").status_code == 400
    assert client.get("/api/meals").json()["total"] == 3
    assert client.delete("/api/meals", params={"confirm": "true"}).json() == {"deleted": 3}
    assert client.get("/api/meals").json() == {"items": [], "total": 0, "limit": 50, "offset": 0}


# ------------------------------------------------------------------ list filters
def test_list_search_pagination_and_order(client):
    for food in ("pizza", "fried_rice", "rice", "dal"):
        save(client, food)
    names = [m["food_name"] for m in client.get("/api/meals").json()["items"]]
    assert names == ["Dal", "Rice", "Fried Rice", "Pizza"]  # newest first
    assert [m["food_name"] for m in client.get("/api/meals", params={"q": "rice"}).json()["items"]] == ["Rice", "Fried Rice"]
    assert [m["food_name"] for m in client.get("/api/meals", params={"q": "fried rice"}).json()["items"]] == ["Fried Rice"]
    assert client.get("/api/meals", params={"q": "%"}).json()["total"] == 0  # wildcard is escaped
    page = client.get("/api/meals", params={"limit": 2, "offset": 2}).json()
    assert page["total"] == 4 and [m["food_name"] for m in page["items"]] == ["Fried Rice", "Pizza"]
    assert client.get("/api/meals", params={"limit": 0}).status_code == 422


def test_date_filter_uses_users_timezone(client):
    # 2026-03-09 20:00 UTC is already 2026-03-10 01:30 in India.
    insert_meal(client, "dal", 198, datetime(2026, 3, 9, 20, 0, tzinfo=UTC))
    day = {"date_from": "2026-03-10", "date_to": "2026-03-10"}
    assert client.get("/api/meals", params={**day, "tz": "Asia/Kolkata"}).json()["total"] == 1
    assert client.get("/api/meals", params={**day, "tz": "UTC"}).json()["total"] == 0
    assert client.get("/api/meals", params={"date_from": "2026-03-09", "date_to": "2026-03-09", "tz": "UTC"}).json()["total"] == 1
    assert client.get("/api/meals", params={"date_from": "2026-03-11"}).json()["total"] == 0
    assert client.get("/api/meals", params={"date_from": "2026-03-12", "date_to": "2026-03-10"}).status_code == 422
    assert client.get("/api/meals", params={"date_from": "not-a-date"}).status_code == 422


def test_day_bounds_utc():
    tz, _ = resolve_tz("Asia/Kolkata")
    start, end = day_bounds_utc(datetime(2026, 3, 10).date(), tz)
    assert start == datetime(2026, 3, 9, 18, 30, tzinfo=UTC) and end == datetime(2026, 3, 10, 18, 30, tzinfo=UTC)
    assert resolve_tz("Not/AZone")[1] == "UTC"


# ------------------------------------------------------------------ dashboard
def test_empty_dashboard_has_no_fake_numbers(client):
    d = client.get("/api/dashboard").json()
    assert d["total_meals"] == 0 and d["today"]["calories"] == 0 and d["recent_meals"] == []
    assert d["most_frequent_food"] is None and d["top_foods"] == []
    assert len(d["week"]) == 7 and all(day["calories"] == 0 for day in d["week"])
    assert d["weekly_summary"]["highest_day"] is None


def test_dashboard_matches_saved_meals(client):
    now = datetime.now(UTC)
    save(client, "pizza", 100)    # 266 / 11 / 33 / 10
    save(client, "pizza", 200)    # 532 / 22 / 66 / 20
    save(client, "rice", 100)     # 130 / 2 / 28 / 0
    insert_meal(client, "dal", 400, now - timedelta(days=2), protein=20, carbs=40, fat=10)
    insert_meal(client, "samosa", 999, now - timedelta(days=30))  # outside the weekly window
    d = client.get("/api/dashboard", params={"tz": "UTC"}).json()

    assert d["total_meals"] == 5
    assert d["today"] == {"calories": 928.0, "protein_g": 35.0, "carbs_g": 127.0, "fat_g": 30.0}
    assert d["today_meals"] == 3
    assert d["most_frequent_food"] == {"food_key": "pizza", "food_name": "Pizza", "count": 2}
    week = d["weekly_summary"]
    assert week["meals"] == 4 and week["days_logged"] == 2
    assert week["total"]["calories"] == 1328.0
    assert week["average_per_day"]["calories"] == round(1328 / 7, 1)
    assert week["highest_day"]["calories"] == 928.0
    assert d["week"][-1]["calories"] == 928.0 and d["week"][-1]["meals"] == 3
    assert sum(day["calories"] for day in d["week"]) == 1328.0
    assert len(d["recent_meals"]) == 5 and d["recent_meals"][0]["food_name"] == "Rice"
    assert d["daily_calorie_goal"] == 2000


def test_goal_exceeded_flag_and_dashboard_goal(client):
    assert client.put("/api/settings", json={"daily_calorie_goal": 500}).status_code == 200
    first = save(client, "rice", 100)
    assert first["goal_exceeded"] is False
    second = save(client, "biryani", 300)  # 876 kcal
    assert second["goal_exceeded"] is True and second["daily_calorie_goal"] == 500
    assert client.get("/api/dashboard").json()["daily_calorie_goal"] == 500


# ------------------------------------------------------------------ profile
def test_profile_defaults_update_and_validation(client):
    p = client.get("/api/profile").json()
    assert p["full_name"] == "" and p["email"] is None and p["avatar_url"] is None and p["total_meals"] == 0
    r = client.put("/api/profile", json={"full_name": "  Asha Rao ", "email": "asha@example.com"})
    assert r.status_code == 200 and r.json()["full_name"] == "Asha Rao" and r.json()["email"] == "asha@example.com"
    bad = client.put("/api/profile", json={"email": "not-an-email"})
    assert bad.status_code == 422 and bad.json()["detail"].startswith("email:")
    assert client.put("/api/profile", json={"full_name": "x" * 500}).status_code == 422
    assert client.put("/api/profile", json={"email": ""}).json()["email"] is None
    assert client.get("/api/profile").json()["full_name"] == "Asha Rao"


def test_avatar_upload_replace_remove(client, settings):
    first = upload(client, "/api/profile/avatar").json()["avatar_url"]
    assert first.startswith("/uploads/avatars/") and client.get(first).status_code == 200
    second = upload(client, "/api/profile/avatar", fmt="PNG").json()["avatar_url"]
    assert second != first and client.get(first).status_code == 404  # old file removed
    assert upload(client, "/api/profile/avatar", data=b"nope").status_code == 422
    assert upload(client, "/api/profile/avatar", mime="text/plain").status_code == 415
    assert client.delete("/api/profile/avatar").json()["avatar_url"] is None
    assert client.get(second).status_code == 404


# ------------------------------------------------------------------ settings
def test_settings_persist_and_validate(client):
    s = client.get("/api/settings").json()
    assert s == {"theme": "system", "daily_calorie_goal": 2000, "notify_goal_alerts": True,
                 "notify_save_confirmations": True}
    client.put("/api/settings", json={"theme": "dark", "notify_goal_alerts": False})
    again = client.get("/api/settings").json()
    assert again["theme"] == "dark" and again["notify_goal_alerts"] is False and again["daily_calorie_goal"] == 2000
    assert client.put("/api/settings", json={"theme": "purple"}).status_code == 422
    assert client.put("/api/settings", json={"daily_calorie_goal": 50}).status_code == 422
    assert client.put("/api/settings", json={"daily_calorie_goal": 99999}).status_code == 422


# ------------------------------------------------------------------ export / reset
def test_export_and_reset(client, analyze_token, settings):
    save(client, "pizza", 100, image_token=analyze_token["image_token"])
    client.put("/api/profile", json={"full_name": "Asha"})
    client.put("/api/settings", json={"theme": "dark"})
    export = client.get("/api/account/export")
    assert "attachment" in export.headers["content-disposition"]
    data = export.json()
    assert len(data["meals"]) == 1 and data["profile"]["full_name"] == "Asha" and data["settings"]["theme"] == "dark"

    assert client.delete("/api/account/data").status_code == 400
    assert client.delete("/api/account/data", params={"confirm": "true"}).json() == {"deleted": 1}
    assert client.get("/api/meals").json()["total"] == 0
    assert client.get("/api/profile").json()["full_name"] == ""
    assert client.get("/api/settings").json()["theme"] == "system"
    assert list((settings.upload_dir / "meals").glob("*.jpg")) == []


# ------------------------------------------------------------------ persistence
def test_data_survives_restart(tmp_path):
    settings = make_settings(tmp_path)
    with TestClient(create_app(settings, FakeRecognizer())) as first:
        analysis = upload(first).json()
        meal = save(first, "dosa", 120, image_token=analysis["image_token"])["meal"]
        first.put("/api/profile", json={"full_name": "Persisted Person", "email": "p@example.com"})
        first.put("/api/settings", json={"theme": "dark", "daily_calorie_goal": 1800})

    # brand-new application instance, same database and upload folder
    with TestClient(create_app(settings, FakeRecognizer())) as second:
        meals = second.get("/api/meals").json()
        assert meals["total"] == 1 and meals["items"][0]["id"] == meal["id"]
        assert meals["items"][0]["calories"] == 201.6
        assert second.get(meals["items"][0]["image_url"]).status_code == 200
        assert second.get("/api/profile").json()["full_name"] == "Persisted Person"
        assert second.get("/api/settings").json()["daily_calorie_goal"] == 1800
        assert second.get("/api/dashboard").json()["total_meals"] == 1
        assert second.get("/api/dashboard").json()["most_frequent_food"]["food_key"] == "dosa"

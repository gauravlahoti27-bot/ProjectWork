"""Shared fixtures.

The API tests inject a ``FakeRecognizer`` so they are fast and need no model download.
It exists ONLY in the test suite. The application itself always uses the real OpenCLIP
recognizer. The real model code path is covered separately in ``test_recognition.py``.
"""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.config import BASE_DIR, Settings
from app.main import create_app
from app.services.food_recognition import ModelUnavailableError, Prediction, RecognitionResult


def make_settings(tmp_path: Path, **overrides) -> Settings:
    values = dict(
        database_url=f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        upload_dir=tmp_path / "uploads",
        nutrition_csv=BASE_DIR / "data" / "nutrition.csv",
        preload_model=False,
        log_level="WARNING",
    )
    values.update(overrides)
    return Settings(_env_file=None, **values)


def make_result(top="pizza", score=0.82, supported=True, low=False, rejection=None) -> RecognitionResult:
    names = {"pizza": "Pizza", "burger": "Burger", "salad": "Salad", "rice": "Rice"}
    keys = [top] + [k for k in ("burger", "salad", "rice") if k != top][:2]
    scores = [score, round((1 - score) * 0.6, 4), round((1 - score) * 0.3, 4)]
    return RecognitionResult(
        predictions=[Prediction(k, names.get(k, k.title()), s) for k, s in zip(keys, scores)],
        supported=supported,
        rejection_label=rejection,
        rejection_probability=0.0 if supported else 0.7,
        confidence=score,
        low_confidence=low,
        model="Fake test recognizer",
        device="cpu",
    )


class FakeRecognizer:
    def __init__(self) -> None:
        self.ready = True
        self.result = make_result()
        self.error: Exception | None = None
        self.calls = 0

    def predict(self, image):
        self.calls += 1
        if self.error:
            raise self.error
        if not self.ready:
            raise ModelUnavailableError("not loaded")
        return self.result

    def info(self) -> dict:
        return {"name": "fake", "pretrained": "none", "device": "cpu", "ready": self.ready,
                "error": None, "food_classes": 21}


def image_bytes(fmt: str = "JPEG", size=(160, 120), color=(200, 120, 60)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format=fmt)
    return buffer.getvalue()


MIME = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "GIF": "image/gif"}


def upload(client: TestClient, url="/api/analyze", fmt="JPEG", **kwargs):
    data = kwargs.pop("data", None)
    if data is None:
        data = image_bytes(fmt)
    mime = kwargs.pop("mime", MIME[fmt])
    return client.post(url, files={"file": (f"meal.{fmt.lower()}", data, mime)})


@pytest.fixture()
def settings(tmp_path):
    return make_settings(tmp_path)


@pytest.fixture()
def recognizer():
    return FakeRecognizer()


@pytest.fixture()
def client(settings, recognizer):
    with TestClient(create_app(settings, recognizer)) as test_client:
        yield test_client


@pytest.fixture()
def analyze_token(client):
    """Analyze a valid image and return (response_json)."""
    response = upload(client)
    assert response.status_code == 200, response.text
    return response.json()

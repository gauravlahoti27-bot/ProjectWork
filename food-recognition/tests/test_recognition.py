"""Tests for the real OpenCLIP code path.

* ``model`` tests build the genuine OpenCLIP ViT-B-32 architecture with RANDOMLY initialised
  weights. They prove the pipeline (tokenizer, preprocessing, normalisation, logit scale,
  prompt ensembling, top-3, rejection logic) runs end to end. They say NOTHING about accuracy.
* ``weights`` tests use the pretrained OpenAI weights (about 350 MB download). Run with
  RUN_WEIGHTS_TESTS=1. Put your own photos in tests/fixtures/<food_key>.jpg (for example
  pizza.jpg, dosa.jpg) to additionally check that the right food is in the top 3.
"""

import os
from pathlib import Path

import pytest
from PIL import Image

from app.config import BASE_DIR
from app.services.food_recognition import (FOOD_PROMPTS, REJECTION_PROMPTS, FoodRecognizer,
                                           ModelUnavailableError)
from app.services.nutrition_service import NutritionService

KEYS = NutritionService(BASE_DIR / "data" / "nutrition.csv").keys()


def test_prompts_cover_every_food_and_no_extras():
    assert set(FOOD_PROMPTS) == set(KEYS)
    assert len(REJECTION_PROMPTS) >= 8


def test_predict_before_load_raises():
    with pytest.raises(ModelUnavailableError):
        FoodRecognizer(KEYS).predict(Image.new("RGB", (64, 64)))


@pytest.fixture(scope="module")
def untrained():
    pytest.importorskip("torch")
    pytest.importorskip("open_clip")
    rec = FoodRecognizer(KEYS, pretrained=None, device="cpu")
    rec.load()
    return rec


@pytest.mark.model
def test_pipeline_runs_with_untrained_weights(untrained):
    img = Image.effect_noise((300, 200), 60).convert("RGB")
    r = untrained.predict(img)
    assert untrained.ready and len(r.predictions) == 3
    scores = [p.score for p in r.predictions]
    assert scores == sorted(scores, reverse=True) and all(0 <= s <= 1 for s in scores)
    assert all(p.food_key in KEYS for p in r.predictions)
    assert 0 <= r.rejection_probability <= 1 and r.confidence == scores[0]
    assert isinstance(r.supported, bool) and (r.rejection_label is None) == r.supported


@pytest.mark.model
def test_probabilities_sum_to_one(untrained):
    torch = untrained._torch
    assert untrained._text_features.shape[0] == len(KEYS) + len(REJECTION_PROMPTS)
    norms = untrained._text_features.norm(dim=-1)
    assert torch.allclose(norms, torch.ones_like(norms), atol=1e-4)  # embeddings are L2-normalised
    r = untrained.predict(Image.new("RGB", (224, 224), (180, 90, 40)))
    assert sum(p.score for p in r.predictions) + 0 <= 1.0001


@pytest.mark.model
def test_handles_odd_image_modes_and_sizes(untrained):
    for img in (Image.new("L", (50, 50)), Image.new("RGBA", (500, 20)), Image.new("RGB", (16, 4000))):
        assert untrained.predict(img).best.food_key in KEYS


weights = pytest.mark.skipif(os.environ.get("RUN_WEIGHTS_TESTS") != "1",
                             reason="set RUN_WEIGHTS_TESTS=1 to download and test the pretrained weights")


@pytest.mark.weights
@weights
def test_pretrained_model_and_optional_photos():
    rec = FoodRecognizer(KEYS, device="cpu")
    rec.load()
    assert abs(rec._logit_scale - 100.0) < 1.0
    photos = sorted((Path(__file__).parent / "fixtures").glob("*.jpg"))
    for photo in photos:
        expected = photo.stem
        if expected not in KEYS:
            continue
        top3 = [p.food_key for p in rec.predict(Image.open(photo)).predictions]
        assert expected in top3, f"{photo.name}: top 3 were {top3}"

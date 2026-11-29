"""GET /api/foods, GET /api/nutrition, POST /api/analyze."""

from __future__ import annotations

import logging
import time

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool

from app import schemas
from app.config import Settings
from app.deps import get_nutrition, get_recognizer, get_settings_dep, get_store
from app.services.food_recognition import ModelUnavailableError, Recognizer
from app.services.nutrition_service import InvalidServingError, NutritionService
from app.utils.images import ImageError, ImageStore, open_image, read_upload, to_jpeg_bytes

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["analysis"])


def _nutrition_out(nutrition: NutritionService, food_key: str, grams: float) -> schemas.NutritionOut:
    entry = nutrition.require(food_key)
    values = nutrition.scale(food_key, grams)
    return schemas.NutritionOut(
        food_key=entry.key, food_name=entry.name, serving_weight_g=values.serving_weight_g,
        calories=values.calories, protein_g=values.protein_g, carbs_g=values.carbs_g, fat_g=values.fat_g,
    )


@router.get("/foods", response_model=schemas.FoodsResponse)
def list_foods(nutrition: NutritionService = Depends(get_nutrition)):
    """Supported foods with reference nutrition values (per ``basis_g`` grams)."""
    return schemas.FoodsResponse(
        basis_g=nutrition.basis_g,
        foods=[schemas.FoodOut(key=f.key, name=f.name, calories=f.calories, protein_g=f.protein_g,
                               carbs_g=f.carbs_g, fat_g=f.fat_g) for f in nutrition.all()],
    )


@router.get("/nutrition", response_model=schemas.NutritionOut)
def estimate_nutrition(food: str = Query(..., min_length=1, max_length=60),
                       grams: float = Query(..., description="Estimated serving weight in grams"),
                       nutrition: NutritionService = Depends(get_nutrition)):
    """Scale the reference values to a serving weight. Used for manual corrections."""
    try:
        return _nutrition_out(nutrition, food, grams)
    except KeyError:
        raise HTTPException(404, f"Unknown food '{food}'.")
    except InvalidServingError as exc:
        raise HTTPException(422, str(exc))


@router.post("/analyze", response_model=schemas.AnalyzeResponse)
async def analyze_food(
    file: UploadFile = File(..., description="JPG, PNG or WebP photo of a meal"),
    settings: Settings = Depends(get_settings_dep),
    nutrition: NutritionService = Depends(get_nutrition),
    recognizer: Recognizer = Depends(get_recognizer),
    store: ImageStore = Depends(get_store),
):
    """Run the OpenCLIP model on an uploaded photo. Results are AI predictions, not verified facts."""
    try:
        data = await read_upload(file, settings.max_upload_bytes)
        image = open_image(data, settings.max_image_pixels)
    except ImageError as exc:
        raise HTTPException(exc.status_code, exc.message)

    if not recognizer.ready:
        raise HTTPException(503, "The AI model is not loaded, so photos cannot be analysed right now. "
                                 "Check /health and the server log.")

    started = time.perf_counter()
    try:
        result = await run_in_threadpool(recognizer.predict, image)
    except ModelUnavailableError as exc:
        raise HTTPException(503, str(exc))
    except Exception:
        logger.exception("Recognition failed")
        raise HTTPException(500, "Recognition failed unexpectedly. Please try another image.")
    logger.info("analysis done", extra={"ms": round((time.perf_counter() - started) * 1000),
                                        "top": result.best.food_key, "confidence": result.confidence,
                                        "supported": result.supported})

    token = store.save_temp(to_jpeg_bytes(image, settings.stored_image_max_side))
    best = result.best
    if not result.supported:
        message = (f"This doesn't look like one of the {len(nutrition.keys())} supported foods "
                   f"(it looks closer to: {result.rejection_label}). If it is a supported food, pick it manually.")
        estimate = None
    else:
        estimate = _nutrition_out(nutrition, best.food_key, nutrition.basis_g)
        if result.low_confidence:
            message = ("The model is not confident about this photo. "
                       "Check the suggestions below and correct the food if needed.")
        else:
            message = "AI prediction. Please confirm the food and adjust the serving size before saving."

    return schemas.AnalyzeResponse(
        supported=result.supported,
        low_confidence=result.low_confidence,
        confidence=result.confidence,
        predictions=[schemas.PredictionOut(food_key=p.food_key, food_name=p.food_name, score=p.score)
                     for p in result.predictions],
        rejection_label=result.rejection_label,
        rejection_probability=result.rejection_probability,
        nutrition=estimate,
        image_token=token,
        message=message,
        model=result.model,
        device=result.device,
        nutrition_basis_g=nutrition.basis_g,
    )

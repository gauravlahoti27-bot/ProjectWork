"""FastAPI dependencies shared by the routers."""

from __future__ import annotations

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.config import Settings
from app.database import DEFAULT_USER_ID, get_db
from app.models import User
from app.services.food_recognition import Recognizer
from app.services.nutrition_service import NutritionService
from app.utils.images import ImageStore


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def get_nutrition(request: Request) -> NutritionService:
    return request.app.state.nutrition


def get_recognizer(request: Request) -> Recognizer:
    return request.app.state.recognizer


def get_store(request: Request) -> ImageStore:
    return request.app.state.image_store


def current_user(db: Session = Depends(get_db)) -> User:
    """The app is single-user (no login). Every record belongs to the default local user."""
    user = db.get(User, DEFAULT_USER_ID)
    if user is None:  # pragma: no cover - init_db guarantees this
        raise RuntimeError("Default user missing")
    return user

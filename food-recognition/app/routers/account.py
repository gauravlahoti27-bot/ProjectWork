"""Profile, settings, data export and data reset."""

from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import schemas
from app.config import Settings
from app.database import get_db
from app.deps import current_user, get_settings_dep, get_store
from app.models import Meal, User, UserPreferences
from app.services import meal_service
from app.utils.images import ImageError, ImageStore, open_image, read_upload

router = APIRouter(prefix="/api", tags=["account"])


def _profile_out(db: Session, user: User) -> schemas.ProfileOut:
    total = db.scalar(select(func.count()).select_from(Meal).where(Meal.user_id == user.id)) or 0
    return schemas.ProfileOut(
        full_name=user.full_name or "",
        email=user.email,
        avatar_url=f"/uploads/{user.avatar_path}" if user.avatar_path else None,
        member_since=user.created_at,
        total_meals=total,
    )


def _settings_out(prefs: UserPreferences) -> schemas.SettingsOut:
    return schemas.SettingsOut(
        theme=prefs.theme,  # type: ignore[arg-type]
        daily_calorie_goal=prefs.daily_calorie_goal,
        notify_goal_alerts=prefs.notify_goal_alerts,
        notify_save_confirmations=prefs.notify_save_confirmations,
    )


# ------------------------------------------------------------------ profile
@router.get("/profile", response_model=schemas.ProfileOut)
def get_profile(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return _profile_out(db, user)


@router.put("/profile", response_model=schemas.ProfileOut)
def update_profile(payload: schemas.ProfileUpdate, db: Session = Depends(get_db),
                   user: User = Depends(current_user)):
    data = payload.model_dump(exclude_unset=True)
    if "full_name" in data and data["full_name"] is not None:
        user.full_name = data["full_name"]
    if "email" in data:
        user.email = data["email"] or None
    db.commit()
    db.refresh(user)
    return _profile_out(db, user)


@router.post("/profile/avatar", response_model=schemas.ProfileOut)
async def upload_avatar(file: UploadFile = File(...), db: Session = Depends(get_db),
                        user: User = Depends(current_user), store: ImageStore = Depends(get_store),
                        settings: Settings = Depends(get_settings_dep)):
    try:
        data = await read_upload(file, min(settings.max_upload_bytes, 4 * 1024 * 1024))
        image = open_image(data, settings.max_image_pixels)
    except ImageError as exc:
        raise HTTPException(exc.status_code, exc.message)
    old = user.avatar_path
    user.avatar_path = store.save_avatar(image)
    db.commit()
    store.delete(old)
    return _profile_out(db, user)


@router.delete("/profile/avatar", response_model=schemas.ProfileOut)
def remove_avatar(db: Session = Depends(get_db), user: User = Depends(current_user),
                  store: ImageStore = Depends(get_store)):
    old = user.avatar_path
    user.avatar_path = None
    db.commit()
    store.delete(old)
    return _profile_out(db, user)


# ------------------------------------------------------------------ settings
@router.get("/settings", response_model=schemas.SettingsOut)
def get_settings(user: User = Depends(current_user)):
    return _settings_out(user.preferences)


@router.put("/settings", response_model=schemas.SettingsOut)
def update_settings(payload: schemas.SettingsUpdate, db: Session = Depends(get_db),
                    user: User = Depends(current_user)):
    prefs = user.preferences
    for field, value in payload.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(prefs, field, value)
    db.commit()
    db.refresh(prefs)
    return _settings_out(prefs)


# ------------------------------------------------------------------ account data
@router.get("/account/export")
def export_data(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Download everything stored about the user as a JSON file."""
    meals = db.scalars(select(Meal).where(Meal.user_id == user.id).order_by(Meal.created_at)).all()
    payload = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "profile": _profile_out(db, user).model_dump(mode="json"),
        "settings": _settings_out(user.preferences).model_dump(),
        "meals": [meal_service.meal_to_out(m).model_dump(mode="json") for m in meals],
    }
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="smart-food-analyzer-export.json"'},
    )


@router.delete("/account/data", response_model=schemas.DeleteResult)
def reset_account(confirm: bool = Query(default=False), db: Session = Depends(get_db),
                  user: User = Depends(current_user), store: ImageStore = Depends(get_store)):
    """Delete all meals and photos, and reset the profile and settings to their defaults."""
    if not confirm:
        raise HTTPException(400, "Pass confirm=true to reset account data.")
    deleted = meal_service.clear_meals(db, store, user.id)
    store.delete(user.avatar_path)
    user.avatar_path = None
    user.full_name = ""
    user.email = None
    prefs = user.preferences
    prefs.theme = "system"
    prefs.daily_calorie_goal = 2000
    prefs.notify_goal_alerts = True
    prefs.notify_save_confirmations = True
    db.commit()
    return schemas.DeleteResult(deleted=deleted)

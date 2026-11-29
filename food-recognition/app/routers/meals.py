"""Meal CRUD and the dashboard."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app import schemas
from app.database import get_db
from app.deps import current_user, get_nutrition, get_store
from app.models import User
from app.services import meal_service
from app.services.nutrition_service import InvalidServingError, NutritionService
from app.utils.images import ImageStore

router = APIRouter(prefix="/api", tags=["meals"])


def _not_found() -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, "Meal not found.")


@router.post("/meals", response_model=schemas.MealSaved, status_code=status.HTTP_201_CREATED)
def create_meal(payload: schemas.MealCreate, db: Session = Depends(get_db), user: User = Depends(current_user),
                nutrition: NutritionService = Depends(get_nutrition), store: ImageStore = Depends(get_store),
                tz: str | None = Query(default=None, description="IANA timezone, e.g. Asia/Kolkata")):
    try:
        meal = meal_service.create_meal(db, user, nutrition, store, payload)
    except KeyError:
        raise HTTPException(422, f"Unknown food '{payload.food_key}'.")
    except InvalidServingError as exc:
        raise HTTPException(422, str(exc))
    total = meal_service.today_calories(db, user.id, tz)
    goal = user.preferences.daily_calorie_goal
    return schemas.MealSaved(meal=meal_service.meal_to_out(meal), today_calories=total,
                             daily_calorie_goal=goal, goal_exceeded=total > goal)


@router.get("/meals", response_model=schemas.MealList)
def list_meals(q: str | None = Query(default=None, max_length=80),
               date_from: date | None = None, date_to: date | None = None,
               tz: str | None = Query(default=None, description="IANA timezone used for the date filters"),
               limit: int = Query(default=50, ge=1, le=200), offset: int = Query(default=0, ge=0),
               db: Session = Depends(get_db), user: User = Depends(current_user)):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "date_from must not be after date_to.")
    rows, total = meal_service.list_meals(db, user.id, q=q, date_from=date_from, date_to=date_to,
                                          tz_name=tz, limit=limit, offset=offset)
    return schemas.MealList(items=[meal_service.meal_to_out(m) for m in rows], total=total,
                            limit=limit, offset=offset)


@router.delete("/meals", response_model=schemas.DeleteResult)
def clear_meals(confirm: bool = Query(default=False, description="Must be true"),
                db: Session = Depends(get_db), user: User = Depends(current_user),
                store: ImageStore = Depends(get_store)):
    """Delete the entire meal history (and stored photos)."""
    if not confirm:
        raise HTTPException(400, "Pass confirm=true to delete all meals.")
    return schemas.DeleteResult(deleted=meal_service.clear_meals(db, store, user.id))


@router.get("/meals/{meal_id}", response_model=schemas.MealOut)
def get_meal(meal_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    meal = meal_service.get_meal(db, user.id, meal_id)
    if meal is None:
        raise _not_found()
    return meal_service.meal_to_out(meal)


@router.put("/meals/{meal_id}", response_model=schemas.MealOut)
def update_meal(meal_id: int, payload: schemas.MealUpdate, db: Session = Depends(get_db),
                user: User = Depends(current_user), nutrition: NutritionService = Depends(get_nutrition)):
    meal = meal_service.get_meal(db, user.id, meal_id)
    if meal is None:
        raise _not_found()
    try:
        meal = meal_service.update_meal(db, meal, nutrition, payload)
    except KeyError:
        raise HTTPException(422, f"Unknown food '{payload.food_key}'.")
    except InvalidServingError as exc:
        raise HTTPException(422, str(exc))
    return meal_service.meal_to_out(meal)


@router.delete("/meals/{meal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_meal(meal_id: int, db: Session = Depends(get_db), user: User = Depends(current_user),
                store: ImageStore = Depends(get_store)):
    meal = meal_service.get_meal(db, user.id, meal_id)
    if meal is None:
        raise _not_found()
    meal_service.delete_meal(db, store, meal)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/dashboard", response_model=schemas.DashboardOut)
def dashboard(tz: str | None = Query(default=None, description="IANA timezone, e.g. Asia/Kolkata"),
              db: Session = Depends(get_db), user: User = Depends(current_user)):
    return meal_service.build_dashboard(db, user, tz)

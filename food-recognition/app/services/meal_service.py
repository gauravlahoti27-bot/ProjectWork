"""Meal persistence and dashboard calculations. Every number comes from saved meal rows."""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app import schemas
from app.models import Meal, User
from app.services.nutrition_service import NutritionService, display_name
from app.utils.images import ImageStore
from app.utils.timeutil import day_bounds_utc, local_date, resolve_tz, today_local


def image_url(path: str | None) -> str | None:
    return f"/uploads/{path}" if path else None


def meal_to_out(meal: Meal) -> schemas.MealOut:
    return schemas.MealOut(
        id=meal.id,
        food_key=meal.food_key,
        food_name=meal.food_name,
        predicted_food_key=meal.predicted_food_key,
        user_corrected=meal.user_corrected,
        confidence=meal.confidence,
        serving_weight_g=meal.serving_weight_g,
        calories=meal.calories,
        protein_g=meal.protein_g,
        carbs_g=meal.carbs_g,
        fat_g=meal.fat_g,
        image_url=image_url(meal.image_path),
        created_at=meal.created_at,
    )


# ---------------------------------------------------------------------- create / update
def create_meal(db: Session, user: User, nutrition: NutritionService, store: ImageStore,
                payload: schemas.MealCreate) -> Meal:
    entry = nutrition.require(payload.food_key)  # KeyError -> handled by the router
    values = nutrition.scale(entry.key, payload.serving_weight_g)

    predicted = nutrition.get(payload.predicted_food_key) if payload.predicted_food_key else None
    meal = Meal(
        user_id=user.id,
        food_key=entry.key,
        food_name=entry.name,
        predicted_food_key=predicted.key if predicted else None,
        user_corrected=bool(predicted and predicted.key != entry.key),
        confidence=payload.confidence if predicted else None,
        serving_weight_g=values.serving_weight_g,
        calories=values.calories,
        protein_g=values.protein_g,
        carbs_g=values.carbs_g,
        fat_g=values.fat_g,
        image_path=store.promote_temp(payload.image_token) if payload.image_token else None,
    )
    db.add(meal)
    db.commit()
    db.refresh(meal)
    return meal


def update_meal(db: Session, meal: Meal, nutrition: NutritionService, payload: schemas.MealUpdate) -> Meal:
    food_key = payload.food_key or meal.food_key
    grams = payload.serving_weight_g if payload.serving_weight_g is not None else meal.serving_weight_g
    entry = nutrition.require(food_key)
    values = nutrition.scale(entry.key, grams)
    if entry.key != meal.food_key and meal.predicted_food_key is not None:
        meal.user_corrected = entry.key != meal.predicted_food_key
    meal.food_key = entry.key
    meal.food_name = entry.name
    meal.serving_weight_g = values.serving_weight_g
    meal.calories = values.calories
    meal.protein_g = values.protein_g
    meal.carbs_g = values.carbs_g
    meal.fat_g = values.fat_g
    db.commit()
    db.refresh(meal)
    return meal


def get_meal(db: Session, user_id: int, meal_id: int) -> Meal | None:
    meal = db.get(Meal, meal_id)
    return meal if meal is not None and meal.user_id == user_id else None


def delete_meal(db: Session, store: ImageStore, meal: Meal) -> None:
    image = meal.image_path
    db.delete(meal)
    db.commit()
    store.delete(image)


def clear_meals(db: Session, store: ImageStore, user_id: int) -> int:
    paths = db.scalars(select(Meal.image_path).where(Meal.user_id == user_id, Meal.image_path.is_not(None))).all()
    count = db.execute(delete(Meal).where(Meal.user_id == user_id)).rowcount or 0
    db.commit()
    for path in paths:
        store.delete(path)
    return count


# ---------------------------------------------------------------------- queries
def list_meals(db: Session, user_id: int, *, q: str | None, date_from: date | None, date_to: date | None,
               tz_name: str | None, limit: int, offset: int) -> tuple[list[Meal], int]:
    tz, _ = resolve_tz(tz_name)
    conditions = [Meal.user_id == user_id]
    if q:
        needle = q.strip().lower().replace("%", r"\%").replace("_", r"\_")
        spaced = needle.replace(" ", "_")
        conditions.append(
            func.lower(Meal.food_name).like(f"%{needle}%", escape="\\")
            | func.lower(Meal.food_key).like(f"%{spaced}%", escape="\\")
        )
    if date_from:
        conditions.append(Meal.created_at >= day_bounds_utc(date_from, tz)[0])
    if date_to:
        conditions.append(Meal.created_at < day_bounds_utc(date_to, tz)[1])
    total = db.scalar(select(func.count()).select_from(Meal).where(*conditions)) or 0
    rows = db.scalars(
        select(Meal).where(*conditions).order_by(Meal.created_at.desc(), Meal.id.desc()).limit(limit).offset(offset)
    ).all()
    return list(rows), total


def _totals(meals: list[Meal]) -> schemas.MacroTotals:
    return schemas.MacroTotals(
        calories=round(sum(m.calories for m in meals), 1),
        protein_g=round(sum(m.protein_g for m in meals), 1),
        carbs_g=round(sum(m.carbs_g for m in meals), 1),
        fat_g=round(sum(m.fat_g for m in meals), 1),
    )


def today_calories(db: Session, user_id: int, tz_name: str | None) -> float:
    tz, _ = resolve_tz(tz_name)
    start, end = day_bounds_utc(today_local(tz), tz)
    total = db.scalar(
        select(func.coalesce(func.sum(Meal.calories), 0.0)).where(
            Meal.user_id == user_id, Meal.created_at >= start, Meal.created_at < end
        )
    )
    return round(float(total or 0.0), 1)


def build_dashboard(db: Session, user: User, tz_name: str | None) -> schemas.DashboardOut:
    tz, tz_label = resolve_tz(tz_name)
    today = today_local(tz)
    days = [today - timedelta(days=offset) for offset in range(6, -1, -1)]
    window_start = day_bounds_utc(days[0], tz)[0]
    window_end = day_bounds_utc(days[-1], tz)[1]

    week_meals = db.scalars(
        select(Meal).where(Meal.user_id == user.id, Meal.created_at >= window_start, Meal.created_at < window_end)
    ).all()
    by_day: dict[date, list[Meal]] = {d: [] for d in days}
    for meal in week_meals:
        by_day.setdefault(local_date(meal.created_at, tz), []).append(meal)

    week: list[schemas.DayPoint] = []
    for d in days:
        meals = by_day.get(d, [])
        week.append(schemas.DayPoint(date=d.isoformat(), label=d.strftime("%a"), meals=len(meals),
                                     **_totals(meals).model_dump()))

    week_total = _totals(list(week_meals))
    logged_days = [p for p in week if p.meals > 0]
    average = schemas.MacroTotals(
        calories=round(week_total.calories / 7, 1),
        protein_g=round(week_total.protein_g / 7, 1),
        carbs_g=round(week_total.carbs_g / 7, 1),
        fat_g=round(week_total.fat_g / 7, 1),
    )
    highest = max(logged_days, key=lambda p: p.calories) if logged_days else None

    today_point = week[-1]
    total_meals = db.scalar(select(func.count()).select_from(Meal).where(Meal.user_id == user.id)) or 0

    counts = Counter(db.scalars(select(Meal.food_key).where(Meal.user_id == user.id)).all())
    latest_by_key: dict[str, datetime] = {
        key: ts for key, ts in db.execute(
            select(Meal.food_key, func.max(Meal.created_at)).where(Meal.user_id == user.id).group_by(Meal.food_key)
        ).all()
    }
    ranked = sorted(counts.items(), key=lambda kv: (-kv[1], -latest_by_key[kv[0]].timestamp(), kv[0]))
    top_foods = [schemas.FrequentFood(food_key=k, food_name=display_name(k), count=c) for k, c in ranked[:5]]

    recent = db.scalars(
        select(Meal).where(Meal.user_id == user.id).order_by(Meal.created_at.desc(), Meal.id.desc()).limit(5)
    ).all()

    return schemas.DashboardOut(
        timezone=tz_label,
        total_meals=total_meals,
        today=schemas.MacroTotals(**{k: getattr(today_point, k) for k in
                                     ("calories", "protein_g", "carbs_g", "fat_g")}),
        today_meals=today_point.meals,
        daily_calorie_goal=user.preferences.daily_calorie_goal,
        week=week,
        weekly_summary=schemas.WeeklySummary(
            total=week_total, average_per_day=average, meals=len(week_meals),
            days_logged=len(logged_days), highest_day=highest,
        ),
        recent_meals=[meal_to_out(m) for m in recent],
        most_frequent_food=top_foods[0] if top_foods else None,
        top_foods=top_foods,
    )

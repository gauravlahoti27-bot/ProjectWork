"""Pydantic request and response models."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


# ------------------------------------------------------------------ foods / nutrition
class FoodOut(BaseModel):
    key: str
    name: str
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float


class FoodsResponse(BaseModel):
    basis_g: float = Field(description="Grams that the listed nutrition values refer to")
    foods: list[FoodOut]


class NutritionOut(BaseModel):
    food_key: str
    food_name: str
    serving_weight_g: float
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    is_estimate: bool = True


# ------------------------------------------------------------------ analysis
class PredictionOut(BaseModel):
    food_key: str
    food_name: str
    score: float = Field(ge=0, le=1)


class AnalyzeResponse(BaseModel):
    supported: bool
    low_confidence: bool
    confidence: float
    predictions: list[PredictionOut]
    rejection_label: str | None = None
    rejection_probability: float
    nutrition: NutritionOut | None = Field(
        default=None, description="Estimate for the top prediction at the reference serving"
    )
    image_token: str = Field(description="Pass to POST /api/meals to keep the analysed photo")
    message: str
    model: str
    device: str
    nutrition_basis_g: float
    is_ai_prediction: bool = True


# ------------------------------------------------------------------ meals
class MealCreate(BaseModel):
    food_key: str = Field(min_length=1, max_length=60)
    serving_weight_g: float = Field(gt=0)
    predicted_food_key: str | None = Field(default=None, max_length=60)
    confidence: float | None = Field(default=None, ge=0, le=1)
    image_token: str | None = Field(default=None, max_length=64)


class MealUpdate(BaseModel):
    food_key: str | None = Field(default=None, min_length=1, max_length=60)
    serving_weight_g: float | None = Field(default=None, gt=0)


class MealOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    food_key: str
    food_name: str
    predicted_food_key: str | None
    user_corrected: bool
    confidence: float | None
    serving_weight_g: float
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    image_url: str | None
    created_at: datetime


class MealList(BaseModel):
    items: list[MealOut]
    total: int
    limit: int
    offset: int


class MealSaved(BaseModel):
    meal: MealOut
    today_calories: float
    daily_calorie_goal: int
    goal_exceeded: bool


class DeleteResult(BaseModel):
    deleted: int


# ------------------------------------------------------------------ dashboard
class MacroTotals(BaseModel):
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float


class DayPoint(MacroTotals):
    date: str  # YYYY-MM-DD in the requested timezone
    label: str
    meals: int


class FrequentFood(BaseModel):
    food_key: str
    food_name: str
    count: int


class WeeklySummary(BaseModel):
    total: MacroTotals
    average_per_day: MacroTotals
    meals: int
    days_logged: int
    highest_day: DayPoint | None


class DashboardOut(BaseModel):
    timezone: str
    total_meals: int
    today: MacroTotals
    today_meals: int
    daily_calorie_goal: int
    week: list[DayPoint]
    weekly_summary: WeeklySummary
    recent_meals: list[MealOut]
    most_frequent_food: FrequentFood | None
    top_foods: list[FrequentFood]


# ------------------------------------------------------------------ profile / settings
class ProfileOut(BaseModel):
    full_name: str
    email: str | None
    avatar_url: str | None
    member_since: datetime
    total_meals: int


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=120)
    email: str | None = Field(default=None, max_length=254)

    @field_validator("full_name")
    @classmethod
    def _strip_name(cls, v: str | None) -> str | None:
        return v.strip() if v is not None else v

    @field_validator("email")
    @classmethod
    def _check_email(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.strip()
        if v == "":
            return ""
        if not EMAIL_RE.match(v):
            raise ValueError("Enter a valid email address.")
        return v


class SettingsOut(BaseModel):
    theme: Literal["light", "dark", "system"]
    daily_calorie_goal: int
    notify_goal_alerts: bool
    notify_save_confirmations: bool


class SettingsUpdate(BaseModel):
    theme: Literal["light", "dark", "system"] | None = None
    daily_calorie_goal: int | None = Field(default=None, ge=500, le=10000)
    notify_goal_alerts: bool | None = None
    notify_save_confirmations: bool | None = None


class HealthOut(BaseModel):
    status: Literal["ok", "degraded"]
    version: str
    database: bool
    model: dict

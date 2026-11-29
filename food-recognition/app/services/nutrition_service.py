"""Nutrition lookup and serving-size scaling.

The bundled ``data/nutrition.csv`` has no unit column. Its values match common
per-100 g reference figures for cooked/prepared foods (for example rice 130 kcal,
grilled chicken 165 kcal / 31 g protein), so this service interprets every row as
"per ``nutrition_basis_g`` grams" (100 g by default) and scales linearly from there.
That assumption is explicit, configurable and documented in the README.
"""

from __future__ import annotations

import csv
import math
from dataclasses import dataclass
from pathlib import Path

REQUIRED_COLUMNS = ("food", "calories", "protein", "fat", "carbs")


class NutritionDataError(RuntimeError):
    """Raised when the nutrition CSV is missing or malformed."""


class InvalidServingError(ValueError):
    """Raised when a serving weight is outside the allowed range."""


@dataclass(frozen=True)
class FoodEntry:
    key: str
    name: str
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float


@dataclass(frozen=True)
class Nutrition:
    serving_weight_g: float
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float


def display_name(key: str) -> str:
    return key.replace("_", " ").strip().title()


class NutritionService:
    def __init__(self, csv_path: Path, basis_g: float = 100.0, min_serving_g: float = 5.0,
                 max_serving_g: float = 2000.0) -> None:
        self.basis_g = basis_g
        self.min_serving_g = min_serving_g
        self.max_serving_g = max_serving_g
        self._foods: dict[str, FoodEntry] = self._load(Path(csv_path))

    @staticmethod
    def _load(path: Path) -> dict[str, FoodEntry]:
        if not path.exists():
            raise NutritionDataError(f"Nutrition file not found: {path}")
        foods: dict[str, FoodEntry] = {}
        with path.open(newline="", encoding="utf-8-sig") as handle:
            reader = csv.DictReader(handle)
            missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
            if missing:
                raise NutritionDataError(f"{path.name} is missing columns: {', '.join(missing)}")
            for line_no, row in enumerate(reader, start=2):
                key = (row["food"] or "").strip().lower()
                if not key:
                    raise NutritionDataError(f"{path.name} line {line_no}: empty food name")
                if key in foods:
                    raise NutritionDataError(f"{path.name} line {line_no}: duplicate food '{key}'")
                try:
                    values = [float(row[c]) for c in ("calories", "protein", "carbs", "fat")]
                except (TypeError, ValueError) as exc:
                    raise NutritionDataError(f"{path.name} line {line_no}: non-numeric value") from exc
                if any(v < 0 or not math.isfinite(v) for v in values):
                    raise NutritionDataError(f"{path.name} line {line_no}: negative or invalid value")
                calories, protein, carbs, fat = values
                foods[key] = FoodEntry(key, display_name(key), calories, protein, carbs, fat)
        if not foods:
            raise NutritionDataError(f"{path.name} contains no foods")
        return foods

    # ------------------------------------------------------------------ queries
    def keys(self) -> list[str]:
        return list(self._foods)

    def all(self) -> list[FoodEntry]:
        return list(self._foods.values())

    def get(self, key: str) -> FoodEntry | None:
        return self._foods.get((key or "").strip().lower())

    def require(self, key: str) -> FoodEntry:
        entry = self.get(key)
        if entry is None:
            raise KeyError(key)
        return entry

    # ------------------------------------------------------------------ scaling
    def validate_serving(self, grams: float) -> float:
        if grams is None or not math.isfinite(grams):
            raise InvalidServingError("Serving weight must be a number.")
        if grams < self.min_serving_g or grams > self.max_serving_g:
            raise InvalidServingError(
                f"Serving weight must be between {self.min_serving_g:g} g and {self.max_serving_g:g} g."
            )
        return float(grams)

    def scale(self, key: str, grams: float) -> Nutrition:
        entry = self.require(key)
        grams = self.validate_serving(grams)
        factor = grams / self.basis_g
        return Nutrition(
            serving_weight_g=round(grams, 1),
            calories=round(entry.calories * factor, 1),
            protein_g=round(entry.protein_g * factor, 1),
            carbs_g=round(entry.carbs_g * factor, 1),
            fat_g=round(entry.fat_g * factor, 1),
        )

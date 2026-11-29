from fastapi import APIRouter
from pydantic import BaseModel

from app.core.deps import DbSession
from app.schemas.alumni import YearCount
from app.services import stats_service

router = APIRouter(prefix="/stats", tags=["Stats"])


class StatsOut(BaseModel):
    alumni: int
    companies: int
    open_jobs: int
    upcoming_events: int
    batches: list[YearCount]


@router.get("", response_model=StatsOut, summary="Public numbers for the landing page and dashboard")
def stats(db: DbSession):
    return stats_service.public_stats(db)

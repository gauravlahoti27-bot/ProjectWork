from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.models.alumni import AlumniProfile
from app.models.event import Event
from app.models.job import Job
from app.models.user import User


def public_stats(db: Session) -> dict:
    alumni_q = (
        select(AlumniProfile)
        .join(User, AlumniProfile.user_id == User.id)
        .where(User.role == "alumni", User.is_active.is_(True), AlumniProfile.is_public.is_(True))
        .subquery()
    )
    batches = db.execute(
        select(alumni_q.c.graduation_year, func.count())
        .where(alumni_q.c.graduation_year.is_not(None))
        .group_by(alumni_q.c.graduation_year)
        .order_by(alumni_q.c.graduation_year)
    ).all()
    companies = db.scalar(select(func.count(func.distinct(func.lower(alumni_q.c.company)))).where(alumni_q.c.company != ""))
    return {
        "alumni": db.scalar(select(func.count()).select_from(alumni_q)) or 0,
        "companies": companies or 0,
        "open_jobs": db.scalar(select(func.count()).select_from(Job).where(Job.is_active.is_(True))) or 0,
        "upcoming_events": db.scalar(
            select(func.count()).select_from(Event).where(func.coalesce(Event.end_time, Event.start_time) >= utcnow())
        ) or 0,
        "batches": [{"year": y, "count": c} for y, c in batches],
    }

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models.job import Job
from app.models.user import User
from app.schemas.common import make_page
from app.schemas.job import JobCreate, JobFilters, JobUpdate
from app.services.alumni_service import like

NON_NULLABLE = {"title", "company", "location", "job_type", "work_mode", "description", "salary_range",
                "apply_url", "is_active"}


def list_jobs(db: Session, f: JobFilters, viewer: User) -> dict:
    stmt = select(Job)
    if f.mine:
        stmt = stmt.where(Job.posted_by_id == viewer.id)  # owners also see their closed postings
    else:
        stmt = stmt.where(Job.is_active.is_(True))

    for term in f.q.split():
        stmt = stmt.where(or_(*(c.ilike(like(term), escape="\\") for c in
                                (Job.title, Job.company, Job.location, Job.description))))
    if f.job_type:
        stmt = stmt.where(Job.job_type == f.job_type)
    if f.work_mode:
        stmt = stmt.where(Job.work_mode == f.work_mode)
    if f.location:
        stmt = stmt.where(Job.location.ilike(like(f.location), escape="\\"))
    if f.company:
        stmt = stmt.where(Job.company.ilike(like(f.company), escape="\\"))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(
        stmt.options(joinedload(Job.poster))
        .order_by(Job.created_at.desc(), Job.id.desc())
        .offset((f.page - 1) * f.page_size)
        .limit(f.page_size)
    ).all()
    return make_page(rows, total, f.page, f.page_size)


def get_job(db: Session, job_id: int, viewer: User) -> Job:
    job = db.scalar(select(Job).options(joinedload(Job.poster)).where(Job.id == job_id))
    if job is None or (not job.is_active and job.posted_by_id != viewer.id and viewer.role != "admin"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Job not found.")
    return job


def create_job(db: Session, user: User, data: JobCreate) -> Job:
    job = Job(**data.model_dump(), posted_by_id=user.id)
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


def _owned_job(db: Session, job_id: int, user: User) -> Job:
    job = db.get(Job, job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Job not found.")
    if job.posted_by_id != user.id and user.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change jobs you posted.")
    return job


def update_job(db: Session, job_id: int, user: User, data: JobUpdate) -> Job:
    job = _owned_job(db, job_id, user)
    for field, value in data.model_dump(exclude_unset=True).items():
        if value is None and field in NON_NULLABLE:
            continue
        setattr(job, field, value)
    db.commit()
    db.refresh(job)
    return job


def delete_job(db: Session, job_id: int, user: User) -> None:
    job = _owned_job(db, job_id, user)
    db.delete(job)
    db.commit()

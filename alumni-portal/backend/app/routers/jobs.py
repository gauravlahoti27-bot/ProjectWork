from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.deps import AlumniOrAdmin, CurrentUser, DbSession
from app.schemas.common import Page
from app.schemas.job import JobCreate, JobFilters, JobOut, JobUpdate
from app.services import job_service

router = APIRouter(prefix="/jobs", tags=["Jobs"])


@router.get("", response_model=Page[JobOut], summary="Search / filter jobs")
def list_jobs(filters: Annotated[JobFilters, Query()], db: DbSession, user: CurrentUser):
    return job_service.list_jobs(db, filters, user)


@router.post("", response_model=JobOut, status_code=status.HTTP_201_CREATED, summary="Post a job (alumni/admin)")
def create_job(data: JobCreate, db: DbSession, user: AlumniOrAdmin):
    return job_service.create_job(db, user, data)


@router.get("/{job_id}", response_model=JobOut)
def get_job(job_id: int, db: DbSession, user: CurrentUser):
    return job_service.get_job(db, job_id, user)


@router.put("/{job_id}", response_model=JobOut, summary="Edit a job (owner/admin)")
def update_job(job_id: int, data: JobUpdate, db: DbSession, user: CurrentUser):
    return job_service.update_job(db, job_id, user, data)


@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a job (owner/admin)")
def delete_job(job_id: int, db: DbSession, user: CurrentUser):
    job_service.delete_job(db, job_id, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

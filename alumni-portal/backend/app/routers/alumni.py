from typing import Annotated

from fastapi import APIRouter, Query

from app.core.deps import CurrentUser, DbSession
from app.schemas.alumni import AlumniFilters, AlumniOut, AlumniUpdate, DirectoryFilterOptions
from app.schemas.common import Page
from app.services import alumni_service

router = APIRouter(prefix="/alumni", tags=["Alumni"])


# NOTE: fixed paths (/filters, /me) must be declared BEFORE /{alumni_id}, or "me" would be parsed as an id.
@router.get("", response_model=Page[AlumniOut], summary="Search / filter the alumni directory")
def list_alumni(filters: Annotated[AlumniFilters, Query()], db: DbSession, _: CurrentUser):
    return alumni_service.search_alumni(db, filters)


@router.get("/filters", response_model=DirectoryFilterOptions, summary="Values for the directory filter UI")
def directory_filters(db: DbSession, _: CurrentUser):
    return alumni_service.filter_options(db)


@router.get("/me", response_model=AlumniOut, summary="My own profile")
def my_profile(user: CurrentUser, db: DbSession):
    return alumni_service.get_or_create_profile(db, user)


@router.put("/me", response_model=AlumniOut, summary="Update my profile")
def update_my_profile(data: AlumniUpdate, user: CurrentUser, db: DbSession):
    return alumni_service.update_profile(db, user, data)


@router.get("/{alumni_id}", response_model=AlumniOut)
def get_alumni(alumni_id: int, user: CurrentUser, db: DbSession):
    return alumni_service.get_alumni_for_viewer(db, alumni_id, user)

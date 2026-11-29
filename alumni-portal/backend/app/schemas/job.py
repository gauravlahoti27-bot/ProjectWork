from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import UTCOut, clean_url

JobType = Literal["full-time", "part-time", "internship", "contract"]
WorkMode = Literal["onsite", "remote", "hybrid"]


class JobBase(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    company: str = Field(min_length=1, max_length=120)
    location: str = Field(default="", max_length=120)
    job_type: JobType = "full-time"
    work_mode: WorkMode = "onsite"
    description: str = Field(default="", max_length=5000)
    salary_range: str = Field(default="", max_length=80)
    apply_url: str = Field(default="", max_length=255)

    @field_validator("title", "company", "location", "salary_range")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()

    @field_validator("apply_url")
    @classmethod
    def _url(cls, v: str) -> str:
        return clean_url(v)


class JobCreate(JobBase):
    pass


class JobUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=160)
    company: str | None = Field(default=None, min_length=1, max_length=120)
    location: str | None = Field(default=None, max_length=120)
    job_type: JobType | None = None
    work_mode: WorkMode | None = None
    description: str | None = Field(default=None, max_length=5000)
    salary_range: str | None = Field(default=None, max_length=80)
    apply_url: str | None = Field(default=None, max_length=255)
    is_active: bool | None = None

    @field_validator("apply_url")
    @classmethod
    def _url(cls, v):
        return None if v is None else clean_url(v)


class JobOut(JobBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    posted_by_id: int
    poster_name: str
    is_active: bool
    created_at: UTCOut


class JobFilters(BaseModel):
    q: str = Field(default="", max_length=100)
    job_type: JobType | None = None
    work_mode: WorkMode | None = None
    location: str = ""
    company: str = ""
    mine: bool = False
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=10, ge=1, le=50)

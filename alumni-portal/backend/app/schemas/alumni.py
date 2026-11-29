from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import clean_url


class AlumniOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    full_name: str
    role: str
    headline: str
    graduation_year: int | None
    branch: str
    company: str
    job_title: str
    location: str
    bio: str
    skills: list[str]
    linkedin_url: str
    github_url: str
    open_to_mentor: bool
    is_public: bool
    completeness: int


class AlumniUpdate(BaseModel):
    """PUT /api/alumni/me - every field optional; only the ones sent are changed."""

    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    headline: str | None = Field(default=None, max_length=160)
    graduation_year: int | None = Field(default=None, ge=1950, le=2100)
    branch: str | None = Field(default=None, max_length=120)
    company: str | None = Field(default=None, max_length=120)
    job_title: str | None = Field(default=None, max_length=120)
    location: str | None = Field(default=None, max_length=120)
    bio: str | None = Field(default=None, max_length=2000)
    skills: list[str] | None = None
    linkedin_url: str | None = Field(default=None, max_length=255)
    github_url: str | None = Field(default=None, max_length=255)
    open_to_mentor: bool | None = None
    is_public: bool | None = None

    @field_validator("linkedin_url", "github_url")
    @classmethod
    def _urls(cls, v):
        return None if v is None else clean_url(v)

    @field_validator("skills")
    @classmethod
    def _skills(cls, v):
        if v is None:
            return v
        cleaned: list[str] = []
        for skill in v:
            skill = skill.replace(",", " ").strip()
            if skill and skill.lower() not in (s.lower() for s in cleaned):
                cleaned.append(skill[:40])
        if len(cleaned) > 20:
            raise ValueError("You can list up to 20 skills.")
        return cleaned


class AlumniFilters(BaseModel):
    """Query parameters of GET /api/alumni."""

    q: str = Field(default="", max_length=100)
    graduation_year: int | None = None
    branch: str = ""
    company: str = ""
    location: str = ""
    skill: str = ""
    open_to_mentor: bool | None = None
    sort: Literal["name", "batch_new", "batch_old"] = "name"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=12, ge=1, le=50)


class YearCount(BaseModel):
    year: int
    count: int


class DirectoryFilterOptions(BaseModel):
    """Everything the directory's filter UI needs in one call."""

    years: list[YearCount]
    branches: list[str]
    locations: list[str]
    skills: list[str]

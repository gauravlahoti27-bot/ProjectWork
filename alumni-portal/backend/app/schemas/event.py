from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.common import UTCIn, UTCOut, clean_url

EventType = Literal["reunion", "webinar", "workshop", "meetup", "career"]


class EventBase(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    description: str = Field(default="", max_length=5000)
    event_type: EventType = "meetup"
    venue: str = Field(default="", max_length=160)
    online_link: str = Field(default="", max_length=255)
    start_time: UTCIn
    end_time: UTCIn | None = None
    capacity: int | None = Field(default=None, ge=1, le=100000)

    @field_validator("title", "venue")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()

    @field_validator("online_link")
    @classmethod
    def _url(cls, v: str) -> str:
        return clean_url(v)

    @model_validator(mode="after")
    def _end_after_start(self) -> Self:
        if self.end_time and self.end_time <= self.start_time:
            raise ValueError("End time must be after the start time.")
        return self


class EventCreate(EventBase):
    pass


class EventUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=160)
    description: str | None = Field(default=None, max_length=5000)
    event_type: EventType | None = None
    venue: str | None = Field(default=None, max_length=160)
    online_link: str | None = Field(default=None, max_length=255)
    start_time: UTCIn | None = None
    end_time: UTCIn | None = None
    capacity: int | None = Field(default=None, ge=1, le=100000)

    @field_validator("online_link")
    @classmethod
    def _url(cls, v):
        return None if v is None else clean_url(v)


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_by_id: int
    creator_name: str
    title: str
    description: str
    event_type: str
    venue: str
    online_link: str
    start_time: UTCOut
    end_time: UTCOut | None
    capacity: int | None
    registrations_count: int
    spots_left: int | None
    is_registered: bool
    is_past: bool


class EventFilters(BaseModel):
    q: str = Field(default="", max_length=100)
    event_type: EventType | None = None
    when: Literal["upcoming", "past", "all"] = "upcoming"
    registered: bool = False
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=10, ge=1, le=50)


class AttendeeOut(BaseModel):
    user_id: int
    full_name: str
    registered_at: UTCOut

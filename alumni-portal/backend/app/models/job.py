from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.time import utcnow


class Job(Base):
    __tablename__ = "jobs"

    id: Mapped[int] = mapped_column(primary_key=True)
    posted_by_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160), index=True)
    company: Mapped[str] = mapped_column(String(120), index=True)
    location: Mapped[str] = mapped_column(String(120), default="", index=True)
    job_type: Mapped[str] = mapped_column(String(20), default="full-time", index=True)
    work_mode: Mapped[str] = mapped_column(String(20), default="onsite")
    description: Mapped[str] = mapped_column(Text, default="")
    salary_range: Mapped[str] = mapped_column(String(80), default="")
    apply_url: Mapped[str] = mapped_column(String(255), default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)

    poster: Mapped["User"] = relationship(back_populates="jobs")

    @property
    def poster_name(self) -> str:
        return self.poster.full_name

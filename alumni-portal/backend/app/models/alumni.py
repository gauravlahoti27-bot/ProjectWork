from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

# Fields that count towards "profile completeness" shown on the profile page.
COMPLETENESS_FIELDS = (
    "headline", "graduation_year", "branch", "company", "job_title",
    "location", "bio", "skills_text", "linkedin_url",
)


class AlumniProfile(Base):
    """Table `alumni`: the public profile that appears in the directory."""

    __tablename__ = "alumni"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)

    headline: Mapped[str] = mapped_column(String(160), default="")
    graduation_year: Mapped[int | None] = mapped_column(Integer, index=True, nullable=True)
    branch: Mapped[str] = mapped_column(String(120), default="", index=True)
    company: Mapped[str] = mapped_column(String(120), default="", index=True)
    job_title: Mapped[str] = mapped_column(String(120), default="")
    location: Mapped[str] = mapped_column(String(120), default="", index=True)
    bio: Mapped[str] = mapped_column(Text, default="")
    # stored as "python, react, sql" - simple to search; exposed to the API as a list (see `skills`)
    skills_text: Mapped[str] = mapped_column("skills", Text, default="")
    linkedin_url: Mapped[str] = mapped_column(String(255), default="")
    github_url: Mapped[str] = mapped_column(String(255), default="")
    open_to_mentor: Mapped[bool] = mapped_column(Boolean, default=False)
    is_public: Mapped[bool] = mapped_column(Boolean, default=True)

    user: Mapped["User"] = relationship(back_populates="profile")

    # --- convenience properties used by the Pydantic schemas -------------------------------------
    @property
    def full_name(self) -> str:
        return self.user.full_name

    @property
    def role(self) -> str:
        return self.user.role

    @property
    def skills(self) -> list[str]:
        return [s.strip() for s in (self.skills_text or "").split(",") if s.strip()]

    @property
    def completeness(self) -> int:
        filled = sum(1 for f in COMPLETENESS_FIELDS if getattr(self, f))
        return round(100 * filled / len(COMPLETENESS_FIELDS))

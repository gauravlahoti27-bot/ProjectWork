"""Importing every model here guarantees SQLAlchemy / Alembic know about all tables."""
from app.models.alumni import AlumniProfile
from app.models.event import Event, EventRegistration
from app.models.job import Job
from app.models.user import User

__all__ = ["User", "AlumniProfile", "Job", "Event", "EventRegistration"]

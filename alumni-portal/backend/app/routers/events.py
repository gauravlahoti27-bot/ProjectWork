from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.core.deps import AlumniOrAdmin, CurrentUser, DbSession
from app.schemas.common import Page
from app.schemas.event import AttendeeOut, EventCreate, EventFilters, EventOut, EventUpdate
from app.services import event_service

router = APIRouter(prefix="/events", tags=["Events"])


@router.get("", response_model=Page[EventOut], summary="List events (upcoming by default)")
def list_events(filters: Annotated[EventFilters, Query()], db: DbSession, user: CurrentUser):
    return event_service.list_events(db, filters, user)


@router.post("", response_model=EventOut, status_code=status.HTTP_201_CREATED, summary="Create an event (alumni/admin)")
def create_event(data: EventCreate, db: DbSession, user: AlumniOrAdmin):
    return event_service.create_event(db, user, data)


@router.get("/{event_id}", response_model=EventOut)
def get_event(event_id: int, db: DbSession, user: CurrentUser):
    return event_service.get_event_out(db, event_id, user)


@router.put("/{event_id}", response_model=EventOut, summary="Edit an event (organiser/admin)")
def update_event(event_id: int, data: EventUpdate, db: DbSession, user: CurrentUser):
    return event_service.update_event(db, event_id, user, data)


@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete an event (organiser/admin)")
def delete_event(event_id: int, db: DbSession, user: CurrentUser):
    event_service.delete_event(db, event_id, user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{event_id}/register", response_model=EventOut, summary="Register for an event")
def register(event_id: int, db: DbSession, user: CurrentUser):
    return event_service.register_for_event(db, event_id, user)


@router.delete("/{event_id}/register", response_model=EventOut, summary="Cancel my registration")
def cancel(event_id: int, db: DbSession, user: CurrentUser):
    return event_service.cancel_registration(db, event_id, user)


@router.get("/{event_id}/attendees", response_model=list[AttendeeOut], summary="Who registered (organiser/admin)")
def attendees(event_id: int, db: DbSession, user: CurrentUser):
    return event_service.list_attendees(db, event_id, user)

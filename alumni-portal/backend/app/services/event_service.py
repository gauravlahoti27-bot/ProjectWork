from datetime import datetime

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.time import utcnow
from app.models.event import Event, EventRegistration
from app.models.user import User
from app.schemas.common import make_page
from app.schemas.event import EventCreate, EventFilters, EventUpdate
from app.services.alumni_service import like


# ---- presentation helpers -------------------------------------------------------------------
def _event_end(event: Event) -> datetime:
    return event.end_time or event.start_time


def serialize_events(db: Session, events: list[Event], viewer: User | None) -> list[dict]:
    """Attach registration counts + 'am I registered?' with two queries total (no N+1)."""
    if not events:
        return []
    ids = [e.id for e in events]
    counts = dict(
        db.execute(
            select(EventRegistration.event_id, func.count())
            .where(EventRegistration.event_id.in_(ids))
            .group_by(EventRegistration.event_id)
        ).all()
    )
    mine: set[int] = set()
    if viewer:
        mine = set(
            db.scalars(
                select(EventRegistration.event_id).where(
                    EventRegistration.event_id.in_(ids), EventRegistration.user_id == viewer.id
                )
            )
        )
    now = utcnow()
    out = []
    for e in events:
        n = counts.get(e.id, 0)
        out.append({
            "id": e.id, "created_by_id": e.created_by_id, "creator_name": e.creator_name,
            "title": e.title, "description": e.description, "event_type": e.event_type,
            "venue": e.venue, "online_link": e.online_link,
            "start_time": e.start_time, "end_time": e.end_time, "capacity": e.capacity,
            "registrations_count": n,
            "spots_left": None if e.capacity is None else max(0, e.capacity - n),
            "is_registered": e.id in mine,
            "is_past": _event_end(e) < now,
        })
    return out


# ---- queries ---------------------------------------------------------------------------------
def list_events(db: Session, f: EventFilters, viewer: User | None) -> dict:
    stmt = select(Event)
    now = utcnow()
    # An event counts as "past" once its end (or, without an end time, its start) has gone by.
    end_expr = func.coalesce(Event.end_time, Event.start_time)
    if f.when == "upcoming":
        stmt = stmt.where(end_expr >= now)
    elif f.when == "past":
        stmt = stmt.where(end_expr < now)

    if f.registered:
        if viewer is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Log in to see your registrations.")
        stmt = stmt.join(EventRegistration, EventRegistration.event_id == Event.id).where(
            EventRegistration.user_id == viewer.id
        )
    for term in f.q.split():
        stmt = stmt.where(or_(*(c.ilike(like(term), escape="\\") for c in
                                (Event.title, Event.description, Event.venue))))
    if f.event_type:
        stmt = stmt.where(Event.event_type == f.event_type)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    order = Event.start_time.desc() if f.when == "past" else Event.start_time.asc()
    rows = db.scalars(
        stmt.options(joinedload(Event.creator)).order_by(order, Event.id)
        .offset((f.page - 1) * f.page_size).limit(f.page_size)
    ).all()
    return make_page(serialize_events(db, list(rows), viewer), total, f.page, f.page_size)


def get_event_or_404(db: Session, event_id: int) -> Event:
    event = db.scalar(select(Event).options(joinedload(Event.creator)).where(Event.id == event_id))
    if event is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found.")
    return event


def get_event_out(db: Session, event_id: int, viewer: User | None) -> dict:
    return serialize_events(db, [get_event_or_404(db, event_id)], viewer)[0]


# ---- create / update / delete -----------------------------------------------------------------
def create_event(db: Session, user: User, data: EventCreate) -> dict:
    event = Event(**data.model_dump(), created_by_id=user.id)
    db.add(event)
    db.commit()
    return get_event_out(db, event.id, user)


def _owned_event(db: Session, event_id: int, user: User) -> Event:
    event = get_event_or_404(db, event_id)
    if event.created_by_id != user.id and user.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change events you created.")
    return event


def update_event(db: Session, event_id: int, user: User, data: EventUpdate) -> dict:
    event = _owned_event(db, event_id, user)
    changes = data.model_dump(exclude_unset=True)
    for field, value in changes.items():
        if value is None and field not in ("end_time", "capacity"):
            continue
        setattr(event, field, value)

    if event.end_time and event.end_time <= event.start_time:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "End time must be after the start time.")
    if event.capacity is not None:
        taken = db.scalar(select(func.count()).select_from(EventRegistration)
                          .where(EventRegistration.event_id == event.id)) or 0
        if event.capacity < taken:
            raise HTTPException(status.HTTP_400_BAD_REQUEST,
                                f"{taken} people have already registered, so capacity can't go below {taken}.")
    db.commit()
    return get_event_out(db, event.id, user)


def delete_event(db: Session, event_id: int, user: User) -> None:
    db.delete(_owned_event(db, event_id, user))
    db.commit()


# ---- registration ----------------------------------------------------------------------------
def register_for_event(db: Session, event_id: int, user: User) -> dict:
    event = get_event_or_404(db, event_id)
    if _event_end(event) < utcnow():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This event has already taken place.")

    already = db.scalar(select(EventRegistration.id).where(
        EventRegistration.event_id == event_id, EventRegistration.user_id == user.id))
    if already:
        raise HTTPException(status.HTTP_409_CONFLICT, "You are already registered for this event.")

    if event.capacity is not None:
        taken = db.scalar(select(func.count()).select_from(EventRegistration)
                          .where(EventRegistration.event_id == event_id)) or 0
        if taken >= event.capacity:
            raise HTTPException(status.HTTP_409_CONFLICT, "This event is full.")

    db.add(EventRegistration(event_id=event_id, user_id=user.id))
    try:
        db.commit()
    except IntegrityError:  # double click / two tabs: the unique constraint caught it
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "You are already registered for this event.")
    return get_event_out(db, event_id, user)


def cancel_registration(db: Session, event_id: int, user: User) -> dict:
    reg = db.scalar(select(EventRegistration).where(
        EventRegistration.event_id == event_id, EventRegistration.user_id == user.id))
    if reg is None:
        get_event_or_404(db, event_id)
        raise HTTPException(status.HTTP_404_NOT_FOUND, "You are not registered for this event.")
    db.delete(reg)
    db.commit()
    return get_event_out(db, event_id, user)


def list_attendees(db: Session, event_id: int, user: User) -> list[dict]:
    _owned_event(db, event_id, user)  # only the organiser (or an admin) sees who is coming
    rows = db.execute(
        select(User.id, User.full_name, EventRegistration.created_at)
        .join(EventRegistration, EventRegistration.user_id == User.id)
        .where(EventRegistration.event_id == event_id)
        .order_by(EventRegistration.created_at)
    ).all()
    return [{"user_id": r[0], "full_name": r[1], "registered_at": r[2]} for r in rows]

"""Timezone helpers: 'today' and 'this week' must follow the user's clock, not the server's."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

UTC = timezone.utc


def resolve_tz(name: str | None) -> tuple[ZoneInfo | timezone, str]:
    """Return (tzinfo, canonical name). Unknown or missing names fall back to UTC."""
    if name:
        try:
            return ZoneInfo(name), name
        except (ZoneInfoNotFoundError, ValueError, OSError):
            pass
    return UTC, "UTC"


def day_bounds_utc(day: date, tz) -> tuple[datetime, datetime]:
    """Start (inclusive) and end (exclusive) of a local calendar day, expressed in UTC."""
    start_local = datetime.combine(day, time.min, tzinfo=tz)
    end_local = datetime.combine(day + timedelta(days=1), time.min, tzinfo=tz)
    return start_local.astimezone(UTC), end_local.astimezone(UTC)


def local_date(dt: datetime, tz) -> date:
    return dt.astimezone(tz).date()


def today_local(tz) -> date:
    return datetime.now(UTC).astimezone(tz).date()

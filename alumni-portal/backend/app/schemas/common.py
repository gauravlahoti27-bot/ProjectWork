from datetime import datetime, timezone
from typing import Annotated, Generic, TypeVar

from pydantic import AfterValidator, BaseModel, BeforeValidator

T = TypeVar("T")


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int
    pages: int


def make_page(items: list, total: int, page: int, page_size: int) -> dict:
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": max(1, -(-total // page_size)),  # ceil division
    }


def _naive_utc(value: datetime) -> datetime:
    """Incoming datetimes -> naive UTC (what the DB stores). Naive input is assumed to be UTC."""
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _aware_utc(value):
    """Outgoing datetimes -> timezone-aware UTC, so JSON has a 'Z' and the browser converts correctly."""
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


UTCIn = Annotated[datetime, AfterValidator(_naive_utc)]
UTCOut = Annotated[datetime, BeforeValidator(_aware_utc)]


def clean_url(value: str) -> str:
    """Allow only empty or http(s) links. Blocks `javascript:` URLs that could run when someone clicks a profile link."""
    value = (value or "").strip()
    if value and not value.lower().startswith(("http://", "https://")):
        raise ValueError("Link must start with http:// or https://")
    return value

from datetime import datetime, timezone


def utcnow() -> datetime:
    """Naive UTC 'now'. The database stores naive UTC datetimes everywhere."""
    return datetime.now(timezone.utc).replace(tzinfo=None)

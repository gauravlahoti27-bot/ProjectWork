from collections import Counter

from fastapi import HTTPException, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models.alumni import AlumniProfile
from app.models.user import User
from app.schemas.alumni import AlumniFilters, AlumniUpdate
from app.schemas.common import make_page


def like(term: str) -> str:
    """Escape LIKE wildcards so a search for '50%' or 'a_b' matches literally."""
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _directory_base():
    """Alumni who are visible in the directory: active users with role 'alumni' and a public profile."""
    return (
        select(AlumniProfile)
        .join(User, AlumniProfile.user_id == User.id)
        .where(User.role == "alumni", User.is_active.is_(True), AlumniProfile.is_public.is_(True))
    )


def get_or_create_profile(db: Session, user: User) -> AlumniProfile:
    if user.profile is None:
        user.profile = AlumniProfile()
        db.add(user)
        db.commit()
        db.refresh(user)
    return user.profile


def search_alumni(db: Session, f: AlumniFilters) -> dict:
    stmt = _directory_base()

    # Free-text: every word must match at least one of the searchable columns.
    searchable = (
        User.full_name, AlumniProfile.headline, AlumniProfile.company, AlumniProfile.job_title,
        AlumniProfile.branch, AlumniProfile.location, AlumniProfile.skills_text,
    )
    for term in f.q.split():
        clauses = [col.ilike(like(term), escape="\\") for col in searchable]
        if term.isdigit() and len(term) == 4:
            clauses.append(AlumniProfile.graduation_year == int(term))
        stmt = stmt.where(or_(*clauses))

    if f.graduation_year:
        stmt = stmt.where(AlumniProfile.graduation_year == f.graduation_year)
    if f.branch:
        stmt = stmt.where(func.lower(AlumniProfile.branch) == f.branch.lower())
    if f.company:
        stmt = stmt.where(AlumniProfile.company.ilike(like(f.company), escape="\\"))
    if f.location:
        stmt = stmt.where(AlumniProfile.location.ilike(like(f.location), escape="\\"))
    if f.skill:
        stmt = stmt.where(AlumniProfile.skills_text.ilike(like(f.skill), escape="\\"))
    if f.open_to_mentor is not None:
        stmt = stmt.where(AlumniProfile.open_to_mentor.is_(f.open_to_mentor))

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0

    order = {
        "name": (func.lower(User.full_name),),
        "batch_new": (AlumniProfile.graduation_year.desc().nulls_last(), func.lower(User.full_name)),
        "batch_old": (AlumniProfile.graduation_year.asc().nulls_last(), func.lower(User.full_name)),
    }[f.sort]
    rows = db.scalars(
        stmt.options(joinedload(AlumniProfile.user))
        .order_by(*order, AlumniProfile.id)
        .offset((f.page - 1) * f.page_size)
        .limit(f.page_size)
    ).all()
    return make_page(rows, total, f.page, f.page_size)


def filter_options(db: Session) -> dict:
    base = _directory_base().subquery()
    years = db.execute(
        select(base.c.graduation_year, func.count())
        .where(base.c.graduation_year.is_not(None))
        .group_by(base.c.graduation_year)
        .order_by(base.c.graduation_year)
    ).all()
    branches = db.scalars(select(base.c.branch).where(base.c.branch != "").distinct().order_by(base.c.branch)).all()
    locations = db.scalars(select(base.c.location).where(base.c.location != "").distinct().order_by(base.c.location)).all()

    skill_counter: Counter[str] = Counter()
    for (skills_text,) in db.execute(select(base.c.skills)):
        for skill in (skills_text or "").split(","):
            if skill.strip():
                skill_counter[skill.strip()] += 1
    top_skills = [s for s, _ in skill_counter.most_common(25)]

    return {
        "years": [{"year": y, "count": c} for y, c in years],
        "branches": list(branches),
        "locations": list(locations),
        "skills": sorted(top_skills, key=str.lower),
    }


def get_alumni_for_viewer(db: Session, alumni_id: int, viewer: User) -> AlumniProfile:
    profile = db.scalar(
        select(AlumniProfile).options(joinedload(AlumniProfile.user)).where(AlumniProfile.id == alumni_id)
    )
    if profile is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Alumni profile not found.")
    is_owner_or_admin = viewer.id == profile.user_id or viewer.role == "admin"
    visible = profile.is_public and profile.user.is_active and profile.user.role == "alumni"
    if not (visible or is_owner_or_admin):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Alumni profile not found.")
    return profile


def update_profile(db: Session, user: User, data: AlumniUpdate) -> AlumniProfile:
    profile = get_or_create_profile(db, user)
    changes = data.model_dump(exclude_unset=True)

    if "full_name" in changes:
        if changes["full_name"]:
            user.full_name = changes["full_name"].strip()
        changes.pop("full_name")
    if "skills" in changes:
        profile.skills_text = ", ".join(changes.pop("skills") or [])

    for field, value in changes.items():
        if value is None and field not in ("graduation_year",):
            continue  # a null for a text/boolean field means "leave unchanged"
        setattr(profile, field, value.strip() if isinstance(value, str) else value)

    db.commit()
    db.refresh(profile)
    return profile

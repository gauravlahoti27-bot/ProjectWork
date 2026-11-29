"""Server-rendered pages and the health check."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import __version__, schemas
from app.database import get_db
from app.deps import get_recognizer
from app.services.food_recognition import Recognizer

router = APIRouter()

PAGES = {
    "home": ("home.html", "Smart Food Analyzer"),
    "analyzer": ("analyzer.html", "Analyze food"),
    "dashboard": ("dashboard.html", "Dashboard"),
    "history": ("history.html", "Meal history"),
    "profile": ("profile.html", "Profile"),
    "settings": ("settings.html", "Settings"),
}


def _render(name: str):
    template, title = PAGES[name]

    async def page(request: Request) -> HTMLResponse:
        templates: Jinja2Templates = request.app.state.templates
        context = {"active": name, "page_title": title, "settings": request.app.state.settings}
        if name == "home":
            context["foods"] = request.app.state.nutrition.all()
            context["basis_g"] = request.app.state.nutrition.basis_g
        return templates.TemplateResponse(request, template, context)

    return page


router.add_api_route("/", _render("home"), methods=["GET"], response_class=HTMLResponse, include_in_schema=False)
for _name in ("analyzer", "dashboard", "history", "profile", "settings"):
    router.add_api_route(f"/{_name}", _render(_name), methods=["GET"], response_class=HTMLResponse,
                         include_in_schema=False)


@router.get("/health", response_model=schemas.HealthOut, tags=["system"])
def health(request: Request, db: Session = Depends(get_db), recognizer: Recognizer = Depends(get_recognizer)):
    """Liveness/readiness: database reachable and AI model loaded."""
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False
    info = recognizer.info()
    ok = db_ok and bool(recognizer.ready)
    return schemas.HealthOut(status="ok" if ok else "degraded", version=__version__, database=db_ok, model=info)

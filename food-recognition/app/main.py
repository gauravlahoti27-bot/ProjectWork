"""FastAPI application factory."""

from __future__ import annotations

import base64
import binascii
import logging
import secrets
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from sqlalchemy.exc import SQLAlchemyError

from app import __version__
from app.config import Settings, get_settings
from app.database import init_db, make_engine, make_session_factory
from app.routers import account, analysis, meals, pages
from app.services.food_recognition import FoodRecognizer, ModelUnavailableError, Recognizer
from app.services.nutrition_service import NutritionService
from app.utils.images import ImageStore
from app.utils.logging_config import configure_logging

logger = logging.getLogger("app")
APP_DIR = Path(__file__).resolve().parent

CSP = (
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
    "script-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; "
    "base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
)


def create_app(settings: Settings | None = None, recognizer: Recognizer | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    nutrition = NutritionService(settings.nutrition_csv, settings.nutrition_basis_g,
                                 settings.min_serving_g, settings.max_serving_g)
    engine = make_engine(settings.resolved_database_url)
    session_factory = make_session_factory(engine)
    init_db(engine, session_factory)
    store = ImageStore(settings.upload_dir)
    if recognizer is None:
        recognizer = FoodRecognizer(
            nutrition.keys(),
            model_name=settings.clip_model_name,
            pretrained=settings.clip_pretrained,
            device=settings.device,
            low_confidence_threshold=settings.low_confidence_threshold,
        )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        removed = store.cleanup_temp()
        if removed:
            logger.info("Removed %d stale temporary uploads", removed)
        if settings.preload_model and not app.state.recognizer.ready and hasattr(app.state.recognizer, "load"):
            started = time.perf_counter()
            try:
                # The first run downloads the model weights (~350 MB) and can take a minute.
                app.state.recognizer.load()
                logger.info("Model loaded in %.1fs", time.perf_counter() - started)
            except ModelUnavailableError as exc:
                logger.error("AI model unavailable - the app will start but /api/analyze returns 503: %s", exc)
        yield
        engine.dispose()

    app = FastAPI(
        title=settings.app_name,
        version=__version__,
        description="AI-powered food recognition (OpenCLIP) and nutrition tracking.",
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.nutrition = nutrition
    app.state.engine = engine
    app.state.session_factory = session_factory
    app.state.image_store = store
    app.state.recognizer = recognizer
    app.state.templates = Jinja2Templates(directory=str(APP_DIR / "templates"))

    # ---------------------------------------------------------------- middleware
    if settings.cors_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_methods=["GET", "POST", "PUT", "DELETE"],
            allow_headers=["Content-Type"],
        )

    @app.middleware("http")
    async def security_and_logging(request: Request, call_next):
        started = time.perf_counter()

        # Optional HTTP Basic auth gate for deployments (the app itself has no user accounts).
        if settings.basic_auth_user and settings.basic_auth_password and request.url.path != "/health":
            if not _basic_auth_ok(request, settings):
                return Response("Authentication required", status_code=401,
                                headers={"WWW-Authenticate": 'Basic realm="Smart Food Analyzer"'})

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        response.headers.setdefault("Content-Security-Policy", CSP)
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        if not request.url.path.startswith("/static"):
            logger.info("request", extra={
                "method": request.method, "path": request.url.path, "status": response.status_code,
                "ms": round((time.perf_counter() - started) * 1000, 1),
            })
        return response

    # ---------------------------------------------------------------- errors
    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError):
        errors = exc.errors()
        first = errors[0] if errors else {}
        where = ".".join(str(p) for p in first.get("loc", []) if p not in ("body", "query"))
        message = first.get("msg", "Invalid request.")
        message = message.removeprefix("Value error, ")
        return JSONResponse(status_code=422, content={
            "detail": f"{where}: {message}" if where else message,
            "errors": [{"field": ".".join(str(p) for p in e.get("loc", [])), "message": e.get("msg", "")}
                       for e in errors],
        })

    @app.exception_handler(SQLAlchemyError)
    async def database_error(_: Request, exc: SQLAlchemyError):
        logger.exception("Database error")
        return JSONResponse(status_code=500, content={"detail": "A database error occurred. Please try again."})

    # ---------------------------------------------------------------- routes
    app.include_router(pages.router)
    app.include_router(analysis.router)
    app.include_router(meals.router)
    app.include_router(account.router)

    @app.get("/favicon.ico", include_in_schema=False)
    async def favicon():
        return FileResponse(APP_DIR / "static" / "images" / "favicon.svg", media_type="image/svg+xml")

    app.mount("/static", StaticFiles(directory=str(APP_DIR / "static")), name="static")
    app.mount("/uploads", StaticFiles(directory=str(settings.upload_dir)), name="uploads")
    return app


def _basic_auth_ok(request: Request, settings: Settings) -> bool:
    header = request.headers.get("authorization", "")
    scheme, _, value = header.partition(" ")
    if scheme.lower() != "basic" or not value:
        return False
    try:
        user, _, password = base64.b64decode(value).decode("utf-8").partition(":")
    except (binascii.Error, UnicodeDecodeError):
        return False
    return secrets.compare_digest(user, settings.basic_auth_user) and \
        secrets.compare_digest(password, settings.basic_auth_password)


app = create_app()

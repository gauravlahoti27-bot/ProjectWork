from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.routers import alumni, auth, events, jobs, stats

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="REST API for the Alumni Portal: authentication, alumni directory, profiles, jobs and events.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (auth.router, alumni.router, jobs.router, events.router, stats.router):
    app.include_router(r, prefix="/api")


@app.get("/api/health", tags=["Health"])
def health():
    return {"status": "ok"}

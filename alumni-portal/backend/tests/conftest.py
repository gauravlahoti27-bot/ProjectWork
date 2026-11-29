import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.main import app


@pytest.fixture()
def client():
    """Fresh in-memory database for every test."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False)

    def override():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def signup(client, email, role="alumni", name="Test User", **extra):
    r = client.post("/api/auth/register", json={
        "full_name": name, "email": email, "password": "Password@123", "role": role, **extra})
    assert r.status_code == 201, r.text
    data = r.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["user"]


@pytest.fixture()
def alumni_headers(client):
    return signup(client, "alum@alumni.demo", "alumni", "Asha Alumna", graduation_year=2020,
                  branch="Computer Engineering")[0]


@pytest.fixture()
def student_headers(client):
    return signup(client, "stud@alumni.demo", "student", "Sam Student")[0]

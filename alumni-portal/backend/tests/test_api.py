from datetime import datetime, timedelta, timezone

from tests.conftest import signup


def iso(delta_days: float) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=delta_days)).isoformat()


# ---------------------------------------------------------------- auth
def test_register_login_me(client):
    headers, user = signup(client, "New@Alumni.Demo", "alumni", "New Person")
    assert user["email"] == "new@alumni.demo"  # emails are normalised to lowercase
    assert "hashed_password" not in user

    r = client.post("/api/auth/login", json={"email": "new@alumni.demo", "password": "Password@123"})
    assert r.status_code == 200
    token = r.json()["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.json()["full_name"] == "New Person"


def test_duplicate_email_and_bad_login(client):
    signup(client, "dup@alumni.demo")
    r = client.post("/api/auth/register", json={
        "full_name": "Dup", "email": "dup@alumni.demo", "password": "Password@123"})
    assert r.status_code == 409
    bad = client.post("/api/auth/login", json={"email": "dup@alumni.demo", "password": "wrong"})
    assert bad.status_code == 401
    unknown = client.post("/api/auth/login", json={"email": "nobody@alumni.demo", "password": "x"})
    assert unknown.status_code == 401
    assert bad.json()["detail"] == unknown.json()["detail"]  # same message: no account probing


def test_validation_and_cannot_self_register_as_admin(client):
    r = client.post("/api/auth/register", json={
        "full_name": "Evil", "email": "evil@alumni.demo", "password": "Password@123", "role": "admin"})
    assert r.status_code == 422
    short = client.post("/api/auth/register", json={
        "full_name": "Shorty", "email": "s@alumni.demo", "password": "123"})
    assert short.status_code == 422


def test_protected_routes_need_token(client):
    for path in ("/api/auth/me", "/api/alumni", "/api/jobs", "/api/events", "/api/alumni/me"):
        assert client.get(path).status_code == 401, path
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer garbage"}).status_code == 401
    assert client.get("/api/stats").status_code == 200  # public


# ---------------------------------------------------------------- profile + directory
def test_profile_update_and_directory_search(client, alumni_headers, student_headers):
    r = client.put("/api/alumni/me", headers=alumni_headers, json={
        "headline": "Backend engineer", "company": "Razorpay", "job_title": "SDE II", "location": "Bengaluru",
        "skills": ["Python", "FastAPI", "python", " SQL "], "open_to_mentor": True,
        "linkedin_url": "https://linkedin.com/in/asha"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["skills"] == ["Python", "FastAPI", "SQL"]  # de-duplicated, trimmed
    assert body["completeness"] > 50

    # a student can see alumni in the directory ...
    res = client.get("/api/alumni", headers=student_headers, params={"q": "razorpay python"})
    assert res.json()["total"] == 1
    assert res.json()["items"][0]["full_name"] == "Asha Alumna"
    assert client.get("/api/alumni", headers=student_headers, params={"graduation_year": 2020}).json()["total"] == 1
    assert client.get("/api/alumni", headers=student_headers, params={"graduation_year": 1999}).json()["total"] == 0
    assert client.get("/api/alumni", headers=student_headers, params={"open_to_mentor": True}).json()["total"] == 1
    assert client.get("/api/alumni", headers=student_headers, params={"q": "100%"}).json()["total"] == 0  # LIKE escaped

    # ... but students themselves are not listed
    assert client.get("/api/alumni", headers=alumni_headers, params={"q": "Sam"}).json()["total"] == 0

    opts = client.get("/api/alumni/filters", headers=student_headers).json()
    assert opts["years"] == [{"year": 2020, "count": 1}]
    assert "Python" in opts["skills"]


def test_profile_rejects_javascript_links_and_private_profiles_hidden(client, alumni_headers, student_headers):
    bad = client.put("/api/alumni/me", headers=alumni_headers, json={"linkedin_url": "javascript:alert(1)"})
    assert bad.status_code == 422

    me = client.get("/api/alumni/me", headers=alumni_headers).json()
    assert client.get(f"/api/alumni/{me['id']}", headers=student_headers).status_code == 200
    client.put("/api/alumni/me", headers=alumni_headers, json={"is_public": False})
    assert client.get(f"/api/alumni/{me['id']}", headers=student_headers).status_code == 404
    assert client.get(f"/api/alumni/{me['id']}", headers=alumni_headers).status_code == 200  # owner still can
    assert client.get("/api/alumni", headers=student_headers).json()["total"] == 0


def test_directory_pagination(client, student_headers):
    for i in range(7):
        signup(client, f"a{i}@alumni.demo", "alumni", f"Person {i}", graduation_year=2015 + i)
    page1 = client.get("/api/alumni", headers=student_headers, params={"page_size": 3, "sort": "batch_new"}).json()
    assert (page1["total"], page1["pages"], len(page1["items"])) == (7, 3, 3)
    assert page1["items"][0]["graduation_year"] == 2021
    page3 = client.get("/api/alumni", headers=student_headers, params={"page_size": 3, "page": 3}).json()
    assert len(page3["items"]) == 1


# ---------------------------------------------------------------- jobs
JOB = {"title": "Backend Developer", "company": "Zomato", "location": "Gurugram", "job_type": "full-time",
       "work_mode": "hybrid", "description": "Build APIs.", "apply_url": "https://example.com/apply"}


def test_job_permissions_and_crud(client, alumni_headers, student_headers):
    assert client.post("/api/jobs", headers=student_headers, json=JOB).status_code == 403  # students can't post
    created = client.post("/api/jobs", headers=alumni_headers, json=JOB)
    assert created.status_code == 201
    job = created.json()
    assert job["poster_name"] == "Asha Alumna"

    listing = client.get("/api/jobs", headers=student_headers, params={"q": "zomato", "work_mode": "hybrid"}).json()
    assert listing["total"] == 1
    assert client.get("/api/jobs", headers=student_headers, params={"job_type": "internship"}).json()["total"] == 0

    # someone else cannot edit or delete it
    other, _ = signup(client, "other@alumni.demo", "alumni", "Other Alum")
    assert client.put(f"/api/jobs/{job['id']}", headers=other, json={"title": "Hacked"}).status_code == 403
    assert client.delete(f"/api/jobs/{job['id']}", headers=other).status_code == 403

    # the owner can close it; it disappears from the public list but stays under "mine"
    r = client.put(f"/api/jobs/{job['id']}", headers=alumni_headers, json={"is_active": False})
    assert r.json()["is_active"] is False
    assert client.get("/api/jobs", headers=student_headers).json()["total"] == 0
    assert client.get("/api/jobs", headers=alumni_headers, params={"mine": True}).json()["total"] == 1
    assert client.get(f"/api/jobs/{job['id']}", headers=student_headers).status_code == 404

    assert client.delete(f"/api/jobs/{job['id']}", headers=alumni_headers).status_code == 204
    assert client.get(f"/api/jobs/{job['id']}", headers=alumni_headers).status_code == 404


def test_job_validation(client, alumni_headers):
    assert client.post("/api/jobs", headers=alumni_headers, json={**JOB, "apply_url": "javascript:alert(1)"}).status_code == 422
    assert client.post("/api/jobs", headers=alumni_headers, json={**JOB, "job_type": "slave"}).status_code == 422


# ---------------------------------------------------------------- events
def make_event(client, headers, **over):
    body = {"title": "Annual Alumni Meet", "venue": "Auditorium", "event_type": "reunion",
            "start_time": iso(10), **over}
    r = client.post("/api/events", headers=headers, json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_event_registration_flow(client, alumni_headers, student_headers):
    ev = make_event(client, alumni_headers, capacity=1)
    assert client.post("/api/events", headers=student_headers, json={"title": "Nope", "start_time": iso(3)}).status_code == 403
    assert ev["spots_left"] == 1 and ev["is_registered"] is False

    r = client.post(f"/api/events/{ev['id']}/register", headers=student_headers)
    assert r.status_code == 200
    assert r.json()["is_registered"] is True and r.json()["spots_left"] == 0

    assert client.post(f"/api/events/{ev['id']}/register", headers=student_headers).status_code == 409  # again
    other, _ = signup(client, "late@alumni.demo", "alumni", "Late Comer")
    assert client.post(f"/api/events/{ev['id']}/register", headers=other).json()["detail"] == "This event is full."

    mine = client.get("/api/events", headers=student_headers, params={"registered": True}).json()
    assert mine["total"] == 1

    # only the organiser sees attendees
    assert client.get(f"/api/events/{ev['id']}/attendees", headers=student_headers).status_code == 403
    att = client.get(f"/api/events/{ev['id']}/attendees", headers=alumni_headers).json()
    assert [a["full_name"] for a in att] == ["Sam Student"]

    # cancel frees the seat
    r = client.delete(f"/api/events/{ev['id']}/register", headers=student_headers)
    assert r.json()["spots_left"] == 1 and r.json()["is_registered"] is False
    assert client.delete(f"/api/events/{ev['id']}/register", headers=student_headers).status_code == 404


def test_past_events_and_filters(client, alumni_headers, student_headers):
    past = make_event(client, alumni_headers, title="Old Meetup", start_time=iso(-5))
    make_event(client, alumni_headers, title="Future Webinar", event_type="webinar", start_time=iso(4))

    upcoming = client.get("/api/events", headers=student_headers).json()
    assert [e["title"] for e in upcoming["items"]] == ["Future Webinar"]
    old = client.get("/api/events", headers=student_headers, params={"when": "past"}).json()
    assert [e["title"] for e in old["items"]] == ["Old Meetup"] and old["items"][0]["is_past"] is True
    assert client.get("/api/events", headers=student_headers, params={"when": "all"}).json()["total"] == 2
    assert client.get("/api/events", headers=student_headers, params={"event_type": "webinar"}).json()["total"] == 1

    assert client.post(f"/api/events/{past['id']}/register", headers=student_headers).status_code == 400


def test_event_validation_and_permissions(client, alumni_headers, student_headers):
    bad = client.post("/api/events", headers=alumni_headers,
                      json={"title": "Backwards", "start_time": iso(5), "end_time": iso(4)})
    assert bad.status_code == 422
    ev = make_event(client, alumni_headers)
    assert client.put(f"/api/events/{ev['id']}", headers=student_headers, json={"title": "Hijack"}).status_code == 403
    assert client.put(f"/api/events/{ev['id']}", headers=alumni_headers, json={"title": "Renamed Meet"}).json()["title"] == "Renamed Meet"
    # naive datetimes (no timezone) are accepted too and returned with a Z
    r = client.post("/api/events", headers=alumni_headers, json={"title": "Naive Time", "start_time": "2031-01-01T10:00:00"})
    assert r.json()["start_time"].endswith("Z")


def test_capacity_cannot_drop_below_registrations(client, alumni_headers, student_headers):
    ev = make_event(client, alumni_headers, capacity=5)
    client.post(f"/api/events/{ev['id']}/register", headers=student_headers)
    other, _ = signup(client, "o2@alumni.demo", "alumni", "O Two")
    client.post(f"/api/events/{ev['id']}/register", headers=other)
    r = client.put(f"/api/events/{ev['id']}", headers=alumni_headers, json={"capacity": 1})
    assert r.status_code == 400
    # admin-less removal of the limit
    r = client.put(f"/api/events/{ev['id']}", headers=alumni_headers, json={"capacity": None})
    assert r.json()["capacity"] is None


def test_stats(client, alumni_headers):
    make_event(client, alumni_headers)
    client.post("/api/jobs", headers=alumni_headers, json=JOB)
    s = client.get("/api/stats").json()
    assert s["alumni"] == 1 and s["open_jobs"] == 1 and s["upcoming_events"] == 1
    assert s["batches"] == [{"year": 2020, "count": 1}]

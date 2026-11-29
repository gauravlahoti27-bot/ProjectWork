# Alumni Nexus

A college alumni portal: find people by batch, browse jobs posted by alumni, and register for events.

**Stack:** React (Vite) · FastAPI · SQLAlchemy · PostgreSQL · JWT authentication

```
React  ->  REST API  ->  FastAPI router  ->  service layer  ->  SQLAlchemy  ->  PostgreSQL
```

## Run it (about 5 minutes)

You need **Python 3.10+**, **Node 18+**, and either **Docker** (for PostgreSQL) or nothing extra (SQLite fallback).

### 1. Database

```bash
docker compose up -d          # starts PostgreSQL on port 5432
```

No Docker yet? Skip this and use SQLite in step 2 (one line in `.env`).

### 2. Backend  (terminal 1)

```bash
cd backend
python -m venv venv
# macOS / Linux:   source venv/bin/activate
# Windows (PowerShell):   venv\Scripts\Activate.ps1
pip install -r requirements.txt

cp .env.example .env          # Windows: copy .env.example .env
# Using SQLite instead of Postgres? Open .env and switch DATABASE_URL to the sqlite line.

alembic upgrade head          # creates the tables
python -m app.seed            # sample alumni, jobs and events (development only)
uvicorn app.main:app --reload
```

API is now at http://localhost:8000 and the **interactive docs are at http://localhost:8000/docs**
(click *Authorize*, log in with an email as the username, and try every endpoint).

### 3. Frontend  (terminal 2)

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. In development the login page has buttons that fill in the demo accounts.

### Demo accounts (password for all: `Password@123`)

| Email | Role | Can do |
|---|---|---|
| `student@alumni.demo` | student | browse directory, jobs, events; register for events |
| `asha.nair@alumni.demo` | alumni | all of the above + post jobs, create events |
| `admin@alumni.demo` | admin | edit or delete anyone's jobs and events |

### Tests

```bash
cd backend && pytest          # 14 tests: auth, permissions, search, jobs, events, capacity
```

## Project layout

```
backend/
  app/
    main.py              app + CORS + router wiring
    core/                config (.env), database session, security (bcrypt + JWT), deps (auth middleware)
    models/              SQLAlchemy tables: user, alumni, job, event (+ event_registrations)
    schemas/             Pydantic request/response shapes and validation
    services/            business rules (search, permissions, capacity...) - routers stay thin
    routers/             HTTP endpoints: auth.py, alumni.py, jobs.py, events.py, stats.py
    seed.py              sample data
  alembic/               database migrations
  tests/
frontend/
  src/
    api/                 one file per backend area (fetch wrapper + endpoints)
    context/             Auth, Theme, Toast providers
    components/          shared UI (Dialog, Fields, BatchStrip, cards, forms...)
    pages/               Landing, Login, Register, Dashboard, AlumniDirectory, Profile, Jobs, Events
    styles/              tokens (light + dark theme), base kit, layout, pages, landing, motion
```

## Database

```
users ──1:1── alumni            login identity  /  public profile (batch, company, skills...)
users ──1:N── jobs              who posted it
users ──1:N── events            who organises it
users ──N:M── events            through event_registrations (unique per user+event)
```

Changing a model? Generate a migration instead of editing tables by hand:

```bash
alembic revision --autogenerate -m "describe the change"
alembic upgrade head
```

## API summary

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` |
| Alumni | `GET /api/alumni` (q, graduation_year, branch, company, location, skill, open_to_mentor, sort, page), `GET /api/alumni/filters`, `GET/PUT /api/alumni/me`, `GET /api/alumni/{id}` |
| Jobs | `GET/POST /api/jobs`, `GET/PUT/DELETE /api/jobs/{id}` |
| Events | `GET/POST /api/events`, `GET/PUT/DELETE /api/events/{id}`, `POST/DELETE /api/events/{id}/register`, `GET /api/events/{id}/attendees` |
| Public | `GET /api/stats`, `GET /api/health` |

## Security notes

- Passwords are hashed with bcrypt. Login errors are identical for "unknown email" and "wrong password".
- Anyone can register as `student` or `alumni`, **never** as `admin`. Create admins in the database.
- Profile, job and event links must start with `http://` or `https://` (blocks `javascript:` links), enforced on both frontend and backend.
- Search input is escaped so `%` and `_` match literally.
- The JWT is kept in `localStorage`. That is fine for a learning project, but an XSS bug could steal it; production apps often use httpOnly cookies.
- **Not included yet:** login rate limiting, email verification, password reset, and alumni verification (right now anyone can sign up as "alumni"). Add these before real use.
- `python -m app.seed` creates accounts with a known password. Never run it on a real server.\n\n## Deploying

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for the complete Vercel + Render + PostgreSQL deployment walkthrough.

The repository includes a Render Blueprint (`render.yaml`) for the FastAPI backend and managed PostgreSQL database, plus `frontend/vercel.json` for SPA route rewrites. The frontend must be configured with `VITE_API_URL`; the backend must have `CORS_ORIGINS` set to the exact Vercel production origin.

The production deployment intentionally does **not** run the demo seed script. Run `python -m app.seed` only against a local development database.

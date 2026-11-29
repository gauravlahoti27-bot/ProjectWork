# Alumni Portal: Team Plan (2 developers)

Your original plan, kept as written where it was sound and corrected where it would have caused problems.
Everything below maps to real files in this repo.

## What was corrected, and why

| Issue in the first draft | Fix |
|---|---|
| **Frontend and backend of one feature were split across people** (e.g. Directory UI = Dev 1, Directory API = Dev 2) with no agreed contract, so the first integration day would be a surprise. | The API is the contract. Both of you read `http://localhost:8000/docs` (auto-generated) and agree on any change in a PR *before* either side codes against it. |
| **Shared files had no owner.** `main.py`, `App.jsx`, `Layout.jsx`, `styles/` and migrations are touched by everyone, which is where merge conflicts come from. | Shared-file rules below. |
| The flow diagram has a **Service Layer**, but no file list mentioned one. | `backend/app/services/` is now explicit: routers stay thin, rules live in services. |
| `users` vs `alumni` tables were never defined. | `users` = login identity (email, password hash, role). `alumni` = the profile (batch, company, skills). One per person. |
| No **roles**. Who may post a job or create an event? | `student`, `alumni`, `admin`. Only alumni/admin post jobs and create events. Owners (and admins) edit/delete their own. Nobody can self-register as admin. |
| "Database: both together" with no concrete deliverable. | Deliverable: both can explain `alembic/versions/0001_*.py` line by line and draw the ER diagram in README.md from memory. |
| Role rotation was a table with no timing. | Rotation is built into the schedule below: each person reviews the other's feature, then implements one small extension in it. |

## Who owns what

### Developer 1
| Feature | Backend | Frontend |
|---|---|---|
| **Authentication** (primary) | `routers/auth.py`, `services/auth_service.py`, `schemas/auth.py`, `core/security.py`, `core/deps.py`, `models/user.py` | `pages/Login.jsx`, `pages/Register.jsx`, `context/AuthContext.jsx`, `components/ProtectedRoute.jsx`, `api/client.js`, `api/auth.js` |
| **Alumni Directory: frontend** | | `pages/AlumniDirectory.jsx`, `components/AlumniCard.jsx`, `ProfilePreview.jsx`, `BatchStrip.jsx`, `api/alumni.js` |
| **Jobs: backend** | `routers/jobs.py`, `services/job_service.py`, `schemas/job.py`, `models/job.py` | |
| **Events: frontend** | | `pages/Events.jsx`, `components/EventCard.jsx`, `EventForm.jsx`, `AttendeesDialog.jsx`, `api/events.js` |

### Developer 2
| Feature | Backend | Frontend |
|---|---|---|
| **Alumni Profile** (primary) | `routers/alumni.py` (`/me`), `services/alumni_service.py` (`update_profile`), `schemas/alumni.py`, `models/alumni.py` | `pages/Profile.jsx` |
| **Alumni Directory: backend** | `routers/alumni.py` (list, `/filters`, `/{id}`), `services/alumni_service.py` (`search_alumni`, `filter_options`) | |
| **Jobs: frontend** | | `pages/Jobs.jsx`, `components/JobCard.jsx`, `JobDetail.jsx`, `JobForm.jsx`, `api/jobs.js` |
| **Events: backend** | `routers/events.py`, `services/event_service.py`, `schemas/event.py`, `models/event.py` | |

### Together
Database design and migrations, project setup, API integration, testing (`backend/tests/`), deployment, documentation.

### Shared files (rules)
`backend/app/main.py`, `frontend/src/App.jsx`, `components/Layout.jsx`, `components/Fields.jsx`, `components/Dialog.jsx`, `styles/*.css`, `seed.py`, `alembic/versions/*`, `Landing.jsx`, `Dashboard.jsx`.

1. Keep PRs touching these small and merge them quickly.
2. `git pull origin main` before you start editing one.
3. **One migration at a time.** If both of you change models, the second person regenerates their migration after the first merges (two migrations with the same parent break `alembic upgrade`).
4. Never reformat a whole shared file.

## How to use this repo: an honest note

This repo is a **complete working reference**, not an empty skeleton. If your goal is to *learn the stack* (it is), do not just run it. For each feature:

1. **Trace one request end to end.** Example for Create Event: `EventForm.jsx` submit -> `api/events.js` -> `POST /api/events` -> `routers/events.py` -> `schemas/event.py` validation -> `services/event_service.py` -> `models/event.py` -> PostgreSQL -> JSON back -> `Events.jsx` reloads. Use the browser's Network tab and `/docs` to watch each hop.
2. **Break it on purpose** (remove a validator, change a column) and read the error.
3. **Re-implement your primary feature from scratch** on a branch with the file closed, then diff against the reference.
4. **Extend it** with one task from the list below that the other person reviews.

You should each be able to explain *your own* files without looking at them. That, not shipping, is the goal you wrote.

## Suggested schedule

| Phase | Both together | Primary dev | Reviewer / second dev |
|---|---|---|---|
| 1. Setup | Run README steps; read `/docs`; draw ER diagram | | |
| 2. Database | Read the migration; run `alembic upgrade/downgrade`; open tables in a SQL client | | |
| 3. Authentication | Learn JWT + bcrypt together | Dev 1 traces + rebuilds | Dev 2 reviews PR, then does *extension A* |
| 4. Profile | Learn Pydantic validation | Dev 2 traces + rebuilds | Dev 1 reviews PR, then does *extension B* |
| 5. Directory | Learn SQL `LIKE`, `JOIN`, pagination | Dev 2 (API) / Dev 1 (UI) | swap review |
| 6. Jobs | | Dev 1 (API) / Dev 2 (UI) | swap review |
| 7. Events | Learn the many-to-many table | Dev 2 (API) / Dev 1 (UI) | swap review |
| 8. Test + deploy | Run pytest; deploy API + frontend; write the report | | |

### Extension ideas (small, reviewable)
- **A (auth):** change-password endpoint + form; or failed-login rate limit.
- **B (profile):** profile photo URL; or "years of experience" field (needs a migration).
- Directory: filter by company; "export results as CSV".
- Jobs: "saved jobs" table (new model + migration + heart button).
- Events: waitlist when full; or calendar (.ics) download.
- Stretch features from the old project: donations, AI career assistant chatbot.

## Per-feature workflow (your 8 steps, kept)

1. Learn the concept together.  2. Design together (endpoint list + fields).  3. Primary developer implements.
4. Second developer reviews.  5. Second developer implements one small related part.
6. Connect frontend + backend + database.  7. Test the whole feature together (`pytest` + click through it).
8. Pull Request, review, merge.

## Git workflow

```
main  (always runs; never commit directly)
 ├── feature/auth
 ├── feature/alumni-profile
 ├── feature/alumni-directory
 ├── feature/jobs
 └── feature/events
```

```bash
git checkout main && git pull
git checkout -b feature/jobs-saved
# ...work, then:
git add -p && git commit -m "Add saved jobs table and endpoint"
git push -u origin feature/jobs-saved     # open a Pull Request on GitHub
```

PR checklist: `pytest` passes, `npm run build` passes, no secrets or `.env` committed, README updated if setup changed.

## Final goal

Both of you can explain and modify: React, JavaScript, FastAPI, Python, REST, PostgreSQL, SQL, SQLAlchemy, Alembic migrations, JWT authentication, Git/GitHub, API integration, testing and deployment.

# Deployment guide — Alumni Nexus

This project is split into two deployable services:

- **Frontend:** React + Vite on Vercel
- **Backend:** FastAPI on Render
- **Database:** Managed PostgreSQL created by the Render Blueprint

Do not deploy the SQLite database file. Vercel and Render's ephemeral filesystems are not a persistent production database.

## 1. Push the project to GitHub

1. Extract this project.
2. Open the `alumni-portal` folder.
3. Create a GitHub repository and push the complete folder contents.
4. Confirm that `render.yaml` is at the repository root and that `backend/` and `frontend/` are directly inside it.

## 2. Deploy the backend and database on Render

1. Sign in to [Render](https://render.com/).
2. Choose **New → Blueprint**.
3. Connect the GitHub repository containing this project.
4. Render reads `render.yaml` and proposes:
   - `alumni-portal-api` (FastAPI web service)
   - `alumni-portal-db` (PostgreSQL database)
5. Review the plan and create the resources.
6. Wait for the API service to become live.
7. Copy its public URL, for example `https://alumni-portal-api.onrender.com`.
8. Open `https://YOUR-API-URL/api/health`. It should return `{"status":"ok"}`.

The Blueprint generates `SECRET_KEY` and wires the managed database connection string into `DATABASE_URL`. Database migrations run when the service starts.

### Set backend CORS

In Render → `alumni-portal-api` → **Environment**, set:

`CORS_ORIGINS=https://YOUR-VERCEL-PROJECT.vercel.app`

Use the exact Vercel production domain, with no trailing slash. If you use a second custom domain, include both origins separated by a comma. Save changes and redeploy.

## 3. Deploy the frontend on Vercel

1. Sign in to [Vercel](https://vercel.com/).
2. Choose **Add New → Project** and import the same GitHub repository.
3. Set **Root Directory** to `frontend`.
4. Use these settings:
   - Framework preset: Vite
   - Build command: `npm run build`
   - Output directory: `dist`
   - Install command: `npm install` (or leave the default)
5. Before deploying, add this Environment Variable:

   `VITE_API_URL=https://YOUR-API-URL.onrender.com`

   Replace the value with the actual Render API URL. Do not append `/api`.
6. Deploy the project.
7. Copy the Vercel production URL.
8. Return to Render and set `CORS_ORIGINS` to that exact URL as described above, then redeploy the backend if required.

The included `frontend/vercel.json` rewrites client-side routes to `index.html`, so refreshing pages such as `/login` works on Vercel.

## 4. Important production notes

- **Do not run `python -m app.seed` on the public production database.** It creates demo users with the known password `Password@123` and inserts sample alumni, jobs, and events. The Render deployment intentionally does not seed demo data.
- Create the first real admin through a secure, controlled database operation. Do not make public registration accept the `admin` role.
- Use a strong, persistent `SECRET_KEY`. Render generates one through the Blueprint.
- Keep the PostgreSQL database attached to the Render service. Do not use SQLite for a deployed production service.
- Free hosting plans may sleep, have resource limits, or have database retention limits. Check the current provider plan details before using this for real users.
- Before inviting real students/alumni, add and test email verification, password reset, login rate limiting, alumni verification, backups, and a secure admin provisioning process. These are not included in this project.
- The app currently stores JWTs in browser `localStorage`; treat this as a portfolio/demo deployment until the authentication storage and remaining security gaps have been reviewed.

## 5. Local development

For local use, copy `backend/.env.example` to `backend/.env`. It defaults to SQLite. Then follow the local setup in `README.md`.

Backend:
```bash
cd backend
python -m venv venv
# Windows PowerShell: venv\\Scripts\\Activate.ps1
pip install -r requirements.txt
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload
```

Frontend, in a second terminal:
```bash
cd frontend
npm install
npm run dev
```

Local demo accounts (only after running the local seed command; password for all is `Password@123`):
- `student@alumni.demo`
- `asha.nair@alumni.demo`
- `admin@alumni.demo`

## 6. Troubleshooting

- **Frontend says it cannot reach the server:** verify `VITE_API_URL` is the Render API base URL and redeploy Vercel after changing it.
- **Browser reports a CORS error:** set Render `CORS_ORIGINS` to the exact Vercel origin, including `https://` and without a trailing slash.
- **API health check fails:** inspect Render service logs. Check that the database was created and migrations completed.
- **Login fails on a new deployment:** no demo users are created in production. Register a real student/alumni account; provision an admin separately and securely.
- **Render first request is slow:** free web services may spin down while idle. Wait for the service to wake up and retry.

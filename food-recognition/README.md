---
title: Smart Food Analyzer
emoji: 🍱
colorFrom: green
colorTo: yellow
sdk: docker
app_port: 8000
pinned: false
---

# Smart Food Analyzer

AI-powered food recognition and nutrition tracking. Upload a photo of a meal, let an **OpenCLIP ViT-B-32** model suggest what it is, confirm the food and the portion, and save it to a local nutrition log with a dashboard and searchable history.

Originally built for the Spectrum Hackathon; rebuilt as a complete FastAPI + SQLite application.

> **Screenshots:** add your own to `docs/screenshots/` after the first run and link them here:
> `![Analyzer](docs/screenshots/analyzer.png)` `![Dashboard](docs/screenshots/dashboard.png)`

## Features

- **Food recognition** with OpenCLIP (zero-shot): top-3 predictions with scores, an uncertainty warning when the model is unsure, and an "unsupported image" result instead of forcing a guess.
- **Manual correction** of the food (from the top 3 or the full list) and of the serving weight. Corrections are stored with the meal.
- **Serving-size scaling** of calories, protein, carbs and fat, labelled as estimates.
- **Meal history** (SQLite): search, date filter, details, edit, delete, photos.
- **Dashboard**: today's totals against a calorie goal, 7-day calorie and macro charts (Chart.js), macro split, weekly summary, most-analyzed foods. Every number is computed from saved meals.
- **Profile** (name, email, optional photo) and **Settings** (light/dark/device theme, calorie goal, goal alerts, browser notifications, export, clear history, reset).
- Works offline once the model is downloaded: fonts, icons and Chart.js are bundled; no paid API keys.

## Technology stack

Python, FastAPI, Uvicorn, SQLAlchemy 2 + SQLite, Pydantic v2, Jinja2, OpenCLIP + PyTorch, Pillow, vanilla JavaScript, Chart.js, pytest.

## How recognition works

1. The model loads **once at startup**. Weights are downloaded on first run (about 350 MB) and cached.
2. Each of the 21 foods has 3 text prompts (more specific for Indian dishes). Their embeddings are normalised, averaged and cached.
3. For an upload: validate and decode to RGB, apply OpenCLIP preprocessing, normalise the image embedding, take cosine similarity with every class, multiply by the model's `logit_scale` (100) and apply softmax.
4. Thirteen *rejection* labels (cake, fruit, soup, a person, a document, ...) compete in the same softmax. If one wins, the image is reported as unsupported.

Two fixes compared with the original prototype: softmax is now applied with the logit scale (the old code applied it to raw cosine values, which made every class score about 5%), and unrelated images are no longer forced into a food class.

### Nutrition basis

`data/nutrition.csv` has no unit column. Its values match standard per-100 g reference figures for prepared foods (for example rice 130 kcal, grilled chicken 165 kcal and 31 g protein), so the app treats every row as **per 100 g** (`nutrition_basis_g`, configurable) and scales linearly. The default serving is 100 g, because the app has no data for typical portion weights and does not invent any. Values are whole numbers in the CSV, so small foods carry rounding error.

## Folder structure

```
food-recognition/
├── app/
│   ├── main.py              app factory, middleware, error handlers
│   ├── config.py            settings (env / .env)
│   ├── database.py          engine, sessions, init
│   ├── models.py            users, user_preferences, meals
│   ├── schemas.py           Pydantic request/response models
│   ├── deps.py              FastAPI dependencies
│   ├── routers/             pages, analysis, meals, account
│   ├── services/            food_recognition (OpenCLIP), nutrition_service, meal_service
│   ├── utils/               images, timeutil, logging_config
│   ├── templates/           Jinja2 pages
│   └── static/              css, js, fonts, icons, vendored Chart.js
├── data/nutrition.csv       nutrition reference (per 100 g)
├── uploads/                 re-encoded meal photos and avatars (created at runtime)
├── tests/                   pytest suite
├── run.py                   start script
├── Dockerfile
├── requirements.txt / requirements-dev.txt
└── .env.example
```

## Installation (Windows PowerShell)

Requires Python 3.10 to 3.13 (`py --version`).

```powershell
cd path\to\food-recognition
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

If PowerShell blocks the activate script, run once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
On Windows, `pip install torch` installs the CPU build by default (about 200 MB). For an NVIDIA GPU, follow https://pytorch.org/get-started/locally/ and set `DEVICE=cuda` in `.env`.

Optional configuration: `Copy-Item .env.example .env` and edit it.

## Run

```powershell
python run.py
```

Open http://localhost:8000. The first start downloads the model weights, so it can take a minute while the console shows no output. Use `python run.py --reload` while developing.

If the model cannot be downloaded the app still starts: pages work, `/health` reports `degraded`, and `/api/analyze` returns a clear 503 instead of fake results.

## Tests

```powershell
pip install -r requirements-dev.txt
pytest
```

- API, database, dashboard, validation, persistence-after-restart, security and link checks use a **fake recognizer defined only in the tests**.
- `tests/test_recognition.py` runs the real OpenCLIP code with random weights to prove the pipeline works. It says nothing about accuracy.
- To test the pretrained model: `$env:RUN_WEIGHTS_TESTS = "1"; pytest tests/test_recognition.py`. Put photos named `pizza.jpg`, `dosa.jpg`, ... in `tests/fixtures/` and the test checks the right food is in the top 3.

## API

Interactive docs: http://localhost:8000/docs

| Method | Path | Purpose |
|---|---|---|
| GET | `/` `/analyzer` `/dashboard` `/history` `/profile` `/settings` | Pages |
| GET | `/health` | Database and model status |
| GET | `/api/foods` | Supported foods and reference values (per `basis_g`) |
| GET | `/api/nutrition?food=&grams=` | Scaled estimate for a food and serving |
| POST | `/api/analyze` | Multipart `file` (JPG/PNG/WebP). Returns top-3, flags, nutrition estimate, `image_token` |
| POST | `/api/meals` | Save a meal: `food_key`, `serving_weight_g`, optional `predicted_food_key`, `confidence`, `image_token`. 201 |
| GET | `/api/meals` | List: `q`, `date_from`, `date_to`, `tz`, `limit`, `offset` |
| GET / PUT / DELETE | `/api/meals/{id}` | Read, edit food/serving (nutrition recomputed), delete (204) |
| DELETE | `/api/meals?confirm=true` | Clear all meals |
| GET | `/api/dashboard?tz=` | Totals, 7-day series, summaries |
| GET / PUT | `/api/profile` | Name and email |
| POST / DELETE | `/api/profile/avatar` | Profile photo |
| GET / PUT | `/api/settings` | Theme, calorie goal, notification preferences |
| GET | `/api/account/export` | Download all data as JSON |
| DELETE | `/api/account/data?confirm=true` | Delete meals and reset profile and settings |

`tz` is an IANA timezone name such as `Asia/Kolkata`; the browser sends it automatically so "today" follows your clock. Errors are JSON: `{"detail": "..."}`.
Status codes: 400 empty file or missing confirmation, 404 unknown meal or food, 413 too large, 415 unsupported type, 422 invalid input, 503 model not loaded.

## Database

SQLite file at `data/smart_food.db`, created automatically. Tables: `users`, `user_preferences`, `meals` (food, AI's first guess and score, whether you corrected it, serving weight, calories, protein, carbs, fat, photo path, UTC timestamp). Nutrition is stored as a snapshot per meal, so changing the CSV never rewrites history. There is no migration tool yet: tables are created if missing.

The app is **single-user and has no login**; all records belong to one local user. The schema keeps a `user_id` so accounts can be added later.

## Security notes

Uploads are type-checked, size-limited, verified as real images, pixel-limited, re-encoded as JPEG (EXIF/GPS stripped) and stored under random names. CORS is off unless `CORS_ORIGINS` lists specific origins (`*` is ignored). A Content-Security-Policy and other headers are set. Passwords are not stored anywhere.

## Deployment

Vercel is not suitable: PyTorch and the model exceed its size limits and the app needs a writable disk. Use a container host with a persistent volume (Render, Railway, Fly.io, a VPS) or Hugging Face Spaces (Docker).

```powershell
docker build -t smart-food-analyzer .
docker run -p 8000:8000 -v sfa-data:/data -e BASIC_AUTH_USER=me -e BASIC_AUTH_PASSWORD=change-me smart-food-analyzer
```

- Mount a persistent volume at `/data`: it holds the SQLite database, uploads and the model cache (`HF_HOME`). Without it, data is lost on every redeploy.
- Run **one worker/instance**: SQLite is not for multiple writers, and each worker would load its own copy of the model.
- Because there are no accounts, **set `BASIC_AUTH_USER` and `BASIC_AUTH_PASSWORD` for any public deployment**, or anyone can read and edit your data. Serve over HTTPS (the host usually does this).
- Needs about 1 GB of RAM. The Dockerfile has not been built in the environment where this project was prepared; check the first build on your machine.

## Limitations

- Recognition covers **21 foods**. Similar dishes (biryani vs fried rice, dosa vs chapati, paneer vs chicken curry) can be confused, and mixed plates with several foods are classified as one.
- Scores are model probabilities over a fixed label set, not calibrated accuracy. The model can be confidently wrong.
- A photo cannot give portion weight. Serving size is whatever you enter, defaulting to 100 g.
- Nutrition values are generic reference figures, not your recipe.
- HEIC and GIF are not accepted; convert to JPG, PNG or WebP.
- Zero-shot accuracy was **not measured** for this project. Test with your own photos before trusting it.

## Troubleshooting

| Problem | Fix |
|---|---|
| `/health` says `degraded`, analyze returns 503 | The weights could not be downloaded. Check your internet connection, then restart. The error is in `/health` and the console. |
| First start looks frozen | It is downloading about 350 MB. Wait. |
| `Activate.ps1 cannot be loaded` | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| Port 8000 in use | `python run.py --port 8001` |
| Wrong "today" total | Your browser timezone is used; check the system clock and timezone. |
| Reset the database | Stop the app, delete `data\smart_food.db*` and `uploads\meals\*`. |

## Future improvements

User accounts, more foods and a larger or fine-tuned model, portion estimation, barcode lookup, a richer nutrition database with per-food serving sizes, database migrations (Alembic), charts for micronutrients.

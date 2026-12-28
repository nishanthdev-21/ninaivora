# Ninaivora

Ninaivora is a personal journaling and life tracking app. The frontend uses React, TypeScript, and Vite. The API uses FastAPI and PostgreSQL. Supabase provides authentication and the hosted PostgreSQL database.

## Requirements

- Node.js 20.19+ or 22.12+ and npm
- Python 3.11+
- A Supabase project

## Configure Supabase

1. Create a Supabase project and wait for its database to finish provisioning.
2. In **Authentication → URL Configuration**, set the Site URL to `http://localhost:5173` and add `http://localhost:5173/reset` as a redirect URL.
3. Find the project URL and anon/publishable key in the Supabase API settings.
4. Copy `frontend/.env.example` to `frontend/.env` and fill in the project URL and anon key.
5. Copy `backend/.env.example` to `backend/.env`. Fill in the same project URL and anon key, then set `DATABASE_URL` to the PostgreSQL connection string from the project’s database settings. Use the direct connection string or a session pooler string, and keep the `postgresql+psycopg://` SQLAlchemy scheme.

Keep the database password and all `.env` files private. Only the frontend anon/publishable key belongs in frontend configuration; never put a service-role key in the frontend.

Account deletion uses Supabase's server-side Admin API. To enable it, put the project service-role/secret key in `backend/.env` as `SUPABASE_SERVICE_ROLE_KEY`. This setting is only used by the API to remove private storage objects and delete the authenticated user. Leave it blank if you do not want account deletion enabled; the rest of the app works without it.

## Install and run

From the project root, use two terminals.

### API and database migration

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate  # Windows PowerShell: .venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload --env-file .env
```

The API is available at `http://localhost:8000`; its health endpoint is `http://localhost:8000/health`. Database changes are managed by Alembic migrations and are applied with `alembic upgrade head`.

### Web app

```sh
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. New accounts may require email verification depending on the Supabase Auth settings. The profile row is created automatically after signup.

## Useful commands

- Frontend production build and TypeScript check: `cd frontend && npm run build`
- Backend tests: `cd backend && python -m pytest`
- Apply later database migrations: `cd backend && alembic upgrade head`

## Current scope

Implemented: authentication, profile settings (timezone, date format, appearance), autosaving Markdown journal entries, tags and pinning, memories and private file attachments, memory collections, scheduled habits and streaks, goal milestones, mood ratings, event locations, timeline, global search, a unified calendar, insights and “On this day,” quick capture, JSON/Markdown/print-to-PDF export, and JSON import.

The account deletion flow is available in Settings when `SUPABASE_SERVICE_ROLE_KEY` is configured in the backend environment. AI features are intentionally out of scope for this build.

Still planned: reminder delivery, richer yearly retrospective views, deployment, CI, and AI features.

The configured Supabase project migrations have been applied. A browser walkthrough and production deployment have not been completed.

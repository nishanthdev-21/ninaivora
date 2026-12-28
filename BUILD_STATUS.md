# Status

## Implemented

- Supabase email/password auth, verification flow, password reset, profile settings, sign out.
- Journal with Markdown formatting, prompts, tags, pinning, server autosave, and per-account local draft recovery.
- Memories, private attachments in Supabase Storage, and memory collections.
- Habits with weekday schedules, pause/resume, completion logs, and schedule-aware streaks.
- Goals with target dates, status, and child milestones.
- Mood ratings/notes and life events with location.
- Cross-module calendar, global search, descriptive insights, weekly totals, and “On this day.”
- Persistent quick capture, JSON import/export, Markdown export, print-to-PDF export.
- Account deletion with password recheck; requires `SUPABASE_SERVICE_ROLE_KEY` in the backend environment.
- Responsive app shell and Settings appearance/date preferences.

## Deferred

- AI features (explicitly excluded for this build).
- Reminder delivery and richer monthly/yearly retrospective views.
- Deployment, CI, production monitoring, and backup/restore operations.

## Migrations

- `0001` profiles, `0002` records, `0003` tags/schedules/attachments, `0004` profile preferences, `0005` memory collections.
- Apply with `cd backend && alembic upgrade head`.

## Verification

- Frontend TypeScript check and production build passed.
- Backend contract/API tests: 13 passed. One PostgreSQL CRUD/isolation test was skipped because `TEST_DATABASE_URL` is not configured.
- Chrome smoke run rendered the timeline, journal, memories, habits, goals, mood, events, calendar, insights, search, and settings screens against intercepted mock API responses. Quick capture opened; no UI status errors or browser console errors were present.
- Backend source and migrations passed Python bytecode compilation.
- Live migrations through `0005` applied to the configured Supabase database.
- Live PostgreSQL CRUD/query execution, real Supabase authentication/storage, and signed-in flows using a real account remain unverified in this pass.

## Configuration note

The app works without a Supabase service-role key. Account deletion returns a setup message until the backend `.env` contains that server-only key.

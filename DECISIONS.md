# Decisions
- Backend checks each token with Supabase `/auth/v1/user`: works with any signing key. Cost: one call per request.
- The backend's database role bypasses RLS, so every query filters by the verified user id. RLS protects direct Supabase API access.
- Tailwind without shadcn/ui until a screen needs dialogs or menus.
- One `records` table serves every module, instead of the blueprint’s separate tables. Split a kind out when it needs its own fields.
- Additive record columns hold tags, pins, mood values, location, category, habit schedule dates, statuses, and collection links while retaining one owner-filtered records API.
- Goal milestones and habit completions are child records with composite user/parent ownership enforced by the database.
- Attachments live in a private Supabase Storage bucket. Object paths begin with the verified user UUID; the API checks record ownership before saving metadata.
- Markdown is stored as text and rendered through a small React formatter; no HTML from a journal entry is injected into the page.
- Account deletion requires a server-only Supabase service-role key. The key is never sent to the frontend.

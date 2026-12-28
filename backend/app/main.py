import base64
import json
import os
import time
from datetime import date, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import available_timezones

import httpx
from fastapi import Depends, FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

engine = create_engine(os.getenv("DATABASE_URL", "postgresql+psycopg://localhost/lifelog"), pool_pre_ping=True)
app = FastAPI(title="Ninaivora API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:5173").split(","),
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
bearer = HTTPBearer(auto_error=False)


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(bearer)) -> str:
    if not cred:
        raise HTTPException(401, "Not signed in")
    try:
        res = httpx.get(
            f"{os.environ['SUPABASE_URL']}/auth/v1/user",
            headers={"apikey": os.environ["SUPABASE_ANON_KEY"], "Authorization": f"Bearer {cred.credentials}"},
            timeout=10,
        )
    except httpx.HTTPError:
        raise HTTPException(503, "Sign-in service unavailable")
    if res.status_code != 200:
        raise HTTPException(401, "Session expired or invalid")
    return res.json()["id"]


class ProfileUpdate(BaseModel):
    display_name: str = Field(max_length=80)
    timezone: str = Field(min_length=1)
    preferred_date_format: Literal["MMM d, yyyy", "dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd"] = "MMM d, yyyy"
    theme: Literal["light", "dark", "system"] = "system"

    @field_validator("timezone", mode="before")
    @classmethod
    def known_timezone(cls, v: object) -> str:
        if not isinstance(v, str):
            raise ValueError("Unknown timezone")
        v = v.strip()
        if v not in available_timezones():
            raise ValueError("Unknown timezone")
        return v


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/api/v1/me")
def get_me(user_id: str = Depends(current_user)):
    with engine.connect() as db:
        row = db.execute(text("select display_name, timezone, preferred_date_format, theme from profiles where id = :id"), {"id": user_id}).mappings().first()
    if not row:
        raise HTTPException(404, "Profile not found")
    return dict(row)


@app.patch("/api/v1/me")
def update_me(body: ProfileUpdate, user_id: str = Depends(current_user)):
    with engine.begin() as db:
        result = db.execute(
            text("update profiles set display_name = :display_name, timezone = :timezone, preferred_date_format = :preferred_date_format, theme = :theme, updated_at = now() where id = :id"),
            {**body.model_dump(), "id": user_id},
        )
    if not result.rowcount:
        raise HTTPException(404, "Profile not found")
    return body


Kind = Literal["journal", "memory", "habit", "habit_log", "goal", "goal_milestone", "mood", "event"]
COLS = "id, kind, title, body, day, done, parent_id, tags, pinned, status, category, schedule_days, start_day, end_day, mood_value, location, collection_id"


class RecordIn(BaseModel):
    kind: Kind
    title: str = Field(min_length=1, max_length=200)
    body: str = Field("", max_length=50_000)
    day: date
    done: bool = False
    parent_id: UUID | None = None
    tags: list[str] = Field(default_factory=list, max_length=30)
    pinned: bool = False
    status: str = Field("active", pattern="^(active|paused|archived|completed|draft|saved)$")
    category: str = Field("", max_length=80)
    schedule_days: list[int] | None = None
    start_day: date | None = None
    end_day: date | None = None
    mood_value: int | None = Field(None, ge=1, le=5)
    location: str = Field("", max_length=200)
    collection_id: UUID | None = None

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, value: list[str]) -> list[str]:
        cleaned = list(dict.fromkeys(tag.strip().lower() for tag in value if tag.strip()))
        if any(len(tag) > 40 for tag in cleaned):
            raise ValueError("Tags must be 40 characters or fewer")
        return cleaned

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Title cannot be blank")
        return value

    @field_validator("schedule_days")
    @classmethod
    def valid_days(cls, value: list[int] | None) -> list[int] | None:
        if value is not None and (any(day < 0 or day > 6 for day in value) or len(set(value)) != len(value)):
            raise ValueError("Schedule days must be unique values from 0 through 6")
        return sorted(value) if value is not None else None


class AttachmentIn(BaseModel):
    record_id: UUID
    storage_path: str = Field(min_length=3, max_length=500)
    original_filename: str = Field(min_length=1, max_length=255)
    mime_type: Literal["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "text/plain"]
    size_bytes: int = Field(gt=0, le=20 * 1024 * 1024)
    caption: str = Field("", max_length=500)


class AttachmentUpdate(BaseModel):
    caption: str = Field("", max_length=500)


class CollectionIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field("", max_length=1000)


class ImportedRecord(RecordIn):
    id: UUID | None = None


class ImportedCollection(BaseModel):
    id: UUID
    name: str = Field(min_length=1, max_length=80)
    description: str = Field("", max_length=1000)


class ImportIn(BaseModel):
    version: int = Field(ge=1, le=1)
    records: list[ImportedRecord] = Field(max_length=10_000)
    collections: list[ImportedCollection] = Field(default_factory=list, max_length=500)


def run(sql: str, params: dict) -> list[dict]:
    try:
        with engine.begin() as db:
            return [dict(r) for r in db.execute(text(sql), params).mappings()]
    except IntegrityError:
        raise HTTPException(409, "Already logged, or linked record not found")


def remove_private_files(paths: list[str], headers: dict[str, str], message: str) -> None:
    if not paths:
        return
    try:
        url = f"{os.environ['SUPABASE_URL']}/storage/v1/object/lifelog-attachments"
        for start in range(0, len(paths), 1000):
            response = httpx.delete(url, headers=headers, json={"prefixes": paths[start:start + 1000]}, timeout=30)
            if response.status_code not in (200, 204):
                raise HTTPException(503, message)
    except httpx.HTTPError:
        raise HTTPException(503, "Private file service unavailable")


def validate_record_relationship(body: RecordIn, user_id: str) -> None:
    if body.kind == "habit_log":
        if not body.parent_id:
            raise HTTPException(422, "A habit completion needs a habit")
        rows = run("select kind, status, schedule_days, start_day, end_day from records where id = :id and user_id = :user_id", {"id": body.parent_id, "user_id": user_id})
        if not rows or rows[0]["kind"] != "habit":
            raise HTTPException(404, "Habit not found")
        habit = rows[0]
        if habit["status"] != "active":
            raise HTTPException(409, "Resume this habit before logging a completion")
        if habit["start_day"] and body.day < habit["start_day"] or habit["end_day"] and body.day > habit["end_day"]:
            raise HTTPException(422, "Completion date is outside this habit’s dates")
        if habit["schedule_days"] and body.day.weekday() not in habit["schedule_days"]:
            raise HTTPException(422, "This habit is not scheduled for that day")
    elif body.kind == "goal_milestone":
        if not body.parent_id:
            raise HTTPException(422, "A milestone needs a goal")
        rows = run("select kind from records where id = :id and user_id = :user_id", {"id": body.parent_id, "user_id": user_id})
        if not rows or rows[0]["kind"] != "goal":
            raise HTTPException(404, "Goal not found")
    elif body.parent_id:
        raise HTTPException(422, "This entry type cannot be linked as a child record")


@app.get("/api/v1/records")
def list_records(
    kind: Kind | None = None, q: str = "", start: date | None = None, end: date | None = None,
    tag: str = "", pinned: bool | None = None, status: str | None = None, parent_id: UUID | None = None,
    limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0), user_id: str = Depends(current_user),
):
    return run(
        f"""select {COLS} from records where user_id = :user_id
        and (cast(:kind as text) is null and kind <> 'habit_log' or kind = :kind)
        and (title ilike :q or body ilike :q or exists (select 1 from unnest(tags) as entry_tag where entry_tag ilike :q))
        and (cast(:tag as text) = '' or :tag = any(tags))
        and (cast(:pinned as boolean) is null or pinned = :pinned)
        and (cast(:status as text) is null or status = :status)
        and (cast(:parent_id as uuid) is null or parent_id = :parent_id)
        and (cast(:start as date) is null or day >= :start)
        and (cast(:end as date) is null or day <= :end)
        order by day desc, created_at desc limit :limit offset :offset""",
        dict(user_id=user_id, kind=kind, q=f"%{q}%", tag=tag.lower(), pinned=pinned, status=status, parent_id=parent_id, start=start, end=end, limit=limit, offset=offset),
    )


@app.get("/api/v1/search")
def global_search(
    q: str = Query(min_length=1, max_length=200), kind: Kind | None = None,
    start: date | None = None, end: date | None = None, tag: str = "", pinned: bool | None = None,
    limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0), user_id: str = Depends(current_user),
):
    return list_records(kind=kind, q=q, start=start, end=end, tag=tag, pinned=pinned, limit=limit, offset=offset, user_id=user_id)


@app.post("/api/v1/records", status_code=201)
def create_record(body: RecordIn, user_id: str = Depends(current_user)):
    validate_record_relationship(body, user_id)
    if body.collection_id and body.kind != "memory":
        raise HTTPException(422, "Only memories can be assigned to a collection")
    return run(
        f"""insert into records (user_id, kind, title, body, day, done, parent_id, tags, pinned, status, category, schedule_days, start_day, end_day, mood_value, location, collection_id)
        values (:user_id, :kind, :title, :body, :day, :done, :parent_id, :tags, :pinned, :status, :category, cast(:schedule_days as smallint[]), :start_day, :end_day, :mood_value, :location, :collection_id) returning {COLS}""",
        {**body.model_dump(), "user_id": user_id},
    )[0]


@app.patch("/api/v1/records/{record_id}")
def update_record(record_id: UUID, body: RecordIn, user_id: str = Depends(current_user)):
    validate_record_relationship(body, user_id)
    if body.collection_id and body.kind != "memory":
        raise HTTPException(422, "Only memories can be assigned to a collection")
    rows = run(
        f"""update records set title = :title, body = :body, day = :day, done = :done, tags = :tags,
        pinned = :pinned, status = :status, category = :category,
        start_day = :start_day, end_day = :end_day, mood_value = :mood_value, location = :location,
        schedule_days = cast(:schedule_days as smallint[]),
        collection_id = :collection_id, updated_at = now()
        where id = :id and user_id = :user_id returning {COLS}""",
        {**body.model_dump(), "id": record_id, "user_id": user_id},
    )
    if not rows:
        raise HTTPException(404, "Not found")
    return rows[0]


@app.delete("/api/v1/records/{record_id}")
def delete_record(record_id: UUID, user_id: str = Depends(current_user), cred: HTTPAuthorizationCredentials | None = Depends(bearer)):
    paths = [row["storage_path"] for row in run("select storage_path from attachments where record_id = :id and user_id = :user_id", {"id": record_id, "user_id": user_id})]
    if paths and cred:
        remove_private_files(paths, {"apikey": os.environ["SUPABASE_ANON_KEY"], "Authorization": f"Bearer {cred.credentials}"}, "Could not remove attached files")
    if not run("delete from records where id = :id and user_id = :user_id returning id", {"id": record_id, "user_id": user_id}):
        raise HTTPException(404, "Not found")
    return {"deleted": True}


@app.get("/api/v1/export")
def export(user_id: str = Depends(current_user)):
    return {
        "version": 1,
        "exported_at": date.today(),
        "profile": run("select display_name, timezone, preferred_date_format, theme from profiles where id = :id", {"id": user_id}),
        "records": run("select * from records where user_id = :id order by day", {"id": user_id}),
        "attachments": run("select id, record_id, original_filename, mime_type, size_bytes, caption, created_at from attachments where user_id = :id order by created_at", {"id": user_id}),
        "collections": run("select id, name, description, created_at, updated_at from memory_collections where user_id = :id order by name", {"id": user_id}),
    }


@app.get("/api/v1/memory-collections")
def list_collections(user_id: str = Depends(current_user)):
    return run("select id, name, description, created_at from memory_collections where user_id = :id order by name", {"id": user_id})


@app.post("/api/v1/memory-collections", status_code=201)
def create_collection(body: CollectionIn, user_id: str = Depends(current_user)):
    try:
        return run("insert into memory_collections (user_id, name, description) values (:id, :name, :description) returning id, name, description, created_at",
                   {"id": user_id, **body.model_dump()})[0]
    except IntegrityError:
        raise HTTPException(409, "A collection with this name already exists")


@app.patch("/api/v1/memory-collections/{collection_id}")
def update_collection(collection_id: UUID, body: CollectionIn, user_id: str = Depends(current_user)):
    rows = run("update memory_collections set name = :name, description = :description, updated_at = now() where id = :id and user_id = :user_id returning id, name, description, created_at",
               {"id": collection_id, "user_id": user_id, **body.model_dump()})
    if not rows:
        raise HTTPException(404, "Collection not found")
    return rows[0]


@app.delete("/api/v1/memory-collections/{collection_id}")
def delete_collection(collection_id: UUID, user_id: str = Depends(current_user)):
    try:
        with engine.begin() as db:
            found = db.execute(text("select id from memory_collections where id = :id and user_id = :user_id"),
                               {"id": collection_id, "user_id": user_id}).first()
            if not found:
                raise HTTPException(404, "Collection not found")
            db.execute(text("update records set collection_id = null where collection_id = :id and user_id = :user_id"),
                       {"id": collection_id, "user_id": user_id})
            result = db.execute(text("delete from memory_collections where id = :id and user_id = :user_id returning id"),
                                {"id": collection_id, "user_id": user_id})
            if not result.first():
                raise HTTPException(404, "Collection not found")
    except IntegrityError:
        raise HTTPException(409, "Could not remove this collection")
    return {"deleted": True}


@app.post("/api/v1/import")
def import_data(body: ImportIn, user_id: str = Depends(current_user)):
    source_to_new: dict[UUID, UUID] = {}
    collection_to_new: dict[UUID, UUID] = {}
    prepared = []
    try:
        with engine.begin() as db:
            for collection in body.collections:
                row = db.execute(text("insert into memory_collections (user_id, name, description) values (:user_id, :name, :description) returning id"),
                                 {"user_id": user_id, "name": collection.name, "description": collection.description}).mappings().one()
                collection_to_new[collection.id] = row["id"]
            for item in body.records:
                values = item.model_dump(exclude={"id", "parent_id"})
                values["user_id"] = user_id
                values["collection_id"] = collection_to_new.get(item.collection_id)
                row = db.execute(
                    text(f"""insert into records (user_id, kind, title, body, day, done, tags, pinned, status, category,
                    schedule_days, start_day, end_day, mood_value, location, collection_id)
                    values (:user_id, :kind, :title, :body, :day, :done, :tags, :pinned, :status, :category,
                    cast(:schedule_days as smallint[]), :start_day, :end_day, :mood_value, :location, :collection_id) returning id"""), values,
                ).mappings().one()
                new_id = row["id"]
                if item.id:
                    source_to_new[item.id] = new_id
                prepared.append((new_id, item.parent_id))
            for new_id, old_parent in prepared:
                if old_parent and old_parent in source_to_new:
                    db.execute(text("update records set parent_id = :parent where id = :id and user_id = :user_id"),
                               {"parent": source_to_new[old_parent], "id": new_id, "user_id": user_id})
    except IntegrityError:
        raise HTTPException(409, "The import contains invalid or duplicate linked records")
    return {"imported": len(prepared)}


@app.get("/api/v1/calendar")
def calendar(start: date, end: date, types: str = "", user_id: str = Depends(current_user)):
    if end < start or (end - start).days > 400:
        raise HTTPException(422, "Choose a date range of up to 400 days")
    allowed = {"journal", "memory", "habit", "habit_log", "goal", "goal_milestone", "mood", "event"}
    requested = [value for value in types.split(",") if value]
    if any(value not in allowed for value in requested):
        raise HTTPException(422, "Unknown activity type")
    type_filter = ",".join(requested)
    return run(
        f"""select {COLS} from records where user_id = :user_id and day between :start and :end
        and kind <> 'habit' and (cast(:types as text) = '' or kind = any(string_to_array(:types, ',')))
        order by day, created_at limit 1000""",
        {"user_id": user_id, "start": start, "end": end, "types": type_filter},
    )


@app.get("/api/v1/insights/overview")
def insights_overview(user_id: str = Depends(current_user)):
    counts = run(
        """select count(*) filter (where kind = 'journal') as journal_entries,
        count(*) filter (where kind = 'memory') as memories,
        count(*) filter (where kind = 'habit') as habits,
        count(*) filter (where kind = 'habit_log') as habit_completions,
        count(*) filter (where kind = 'goal' and status = 'completed') as goals_completed,
        count(distinct day) filter (where kind = 'journal') as journaling_days,
        count(*) filter (where day >= current_date - interval '6 days') as entries_this_week
        from records where user_id = :id""", {"id": user_id},
    )[0]
    tags = run(
        """select tag, count(*) as uses from records cross join lateral unnest(tags) as tag
        where user_id = :id group by tag order by uses desc, tag limit 8""", {"id": user_id},
    )
    recent = run(
        f"select {COLS} from records where user_id = :id and kind <> 'habit_log' order by day desc, created_at desc limit 5",
        {"id": user_id},
    )
    moods = run("select day, mood_value, title from records where user_id = :id and kind = 'mood' and mood_value is not null and day >= current_date - interval '29 days' order by day", {"id": user_id})
    return {**counts, "top_tags": tags, "recent": recent, "mood_history": moods}


@app.get("/api/v1/insights/weekly")
def insights_weekly(today: date | None = None, user_id: str = Depends(current_user)):
    current = today or date.today()
    start = current - timedelta(days=current.weekday())
    records = run(
        """select kind, count(*) as total, count(*) filter (where done) as completed
        from records where user_id = :id and day between :start and :end group by kind order by kind""",
        {"id": user_id, "start": start, "end": current},
    )
    return {"start": start, "end": current, "by_kind": records}


@app.get("/api/v1/insights/monthly")
def insights_monthly(today: date | None = None, user_id: str = Depends(current_user)):
    current = today or date.today()
    start = current.replace(day=1)
    totals = run(
        """select count(*) as entries, count(distinct day) as days_noted,
        count(*) filter (where kind = 'journal') as journal_entries,
        count(*) filter (where kind = 'memory') as memories,
        count(*) filter (where kind = 'habit_log') as habit_check_ins,
        count(*) filter (where kind = 'goal_milestone' and done) as milestones_completed
        from records where user_id = :id and day between :start and :end""",
        {"id": user_id, "start": start, "end": current},
    )[0]
    highlights = run(
        f"select {COLS} from records where user_id = :id and day between :start and :end and kind in ('memory','event') order by day desc limit 5",
        {"id": user_id, "start": start, "end": current},
    )
    return {"start": start, "end": current, **totals, "highlights": highlights}


@app.get("/api/v1/insights/yearly")
def insights_yearly(year: int | None = Query(None, ge=1900, le=2200), user_id: str = Depends(current_user)):
    current_year = date.today().year
    selected_year = year or current_year
    if selected_year > current_year:
        raise HTTPException(422, "Year cannot be in the future")
    start = date(selected_year, 1, 1)
    end = date.today() if selected_year == current_year else date(selected_year, 12, 31)
    totals = run(
        """select count(*) as entries, count(distinct day) as days_noted,
        count(*) filter (where kind = 'journal') as journal_entries,
        count(*) filter (where kind = 'memory') as memories,
        count(*) filter (where kind = 'habit_log') as habit_check_ins,
        count(*) filter (where kind = 'goal' and status = 'completed') as goals_completed,
        count(*) filter (where kind = 'goal_milestone' and done) as milestones_completed
        from records where user_id = :id and day between :start and :end""",
        {"id": user_id, "start": start, "end": end},
    )[0]
    highlights = run(
        f"select {COLS} from records where user_id = :id and day between :start and :end and (pinned or kind in ('memory','event')) order by pinned desc, day desc limit 12",
        {"id": user_id, "start": start, "end": end},
    )
    return {"year": selected_year, "start": start, "end": end, **totals, "highlights": highlights}


@app.get("/api/v1/memories/on-this-day")
def on_this_day(day: date | None = None, user_id: str = Depends(current_user)):
    current = day or date.today()
    return run(
        f"""select {COLS} from records where user_id = :id and kind in ('memory','event','journal')
        and extract(month from day) = extract(month from :today)
        and extract(day from day) = extract(day from :today)
        and extract(year from day) < extract(year from :today)
        order by day desc limit 12""", {"id": user_id, "today": current},
    )


@app.get("/api/v1/records/{record_id}/attachments")
def list_attachments(record_id: UUID, user_id: str = Depends(current_user)):
    return run(
        """select id, record_id, storage_path, original_filename, mime_type, size_bytes, caption, created_at
        from attachments where record_id = :record_id and user_id = :user_id order by created_at""",
        {"record_id": record_id, "user_id": user_id},
    )


@app.post("/api/v1/attachments", status_code=201)
def create_attachment(body: AttachmentIn, user_id: str = Depends(current_user)):
    if not body.storage_path.startswith(f"{user_id}/"):
        raise HTTPException(403, "Attachment path does not belong to this account")
    owned = run("select id from records where id = :id and user_id = :user_id", {"id": body.record_id, "user_id": user_id})
    if not owned:
        raise HTTPException(404, "Record not found")
    try:
        return run(
            """insert into attachments (user_id, record_id, storage_path, original_filename, mime_type, size_bytes, caption)
            values (:user_id, :record_id, :storage_path, :original_filename, :mime_type, :size_bytes, :caption)
            returning id, record_id, storage_path, original_filename, mime_type, size_bytes, caption, created_at""",
            {**body.model_dump(), "user_id": user_id},
        )[0]
    except IntegrityError:
        raise HTTPException(409, "Attachment already exists")


@app.delete("/api/v1/attachments/{attachment_id}")
def delete_attachment(attachment_id: UUID, user_id: str = Depends(current_user), cred: HTTPAuthorizationCredentials | None = Depends(bearer)):
    rows = run("select storage_path from attachments where id = :id and user_id = :user_id", {"id": attachment_id, "user_id": user_id})
    if not rows:
        raise HTTPException(404, "Attachment not found")
    if cred:
        remove_private_files([rows[0]["storage_path"]], {"apikey": os.environ["SUPABASE_ANON_KEY"], "Authorization": f"Bearer {cred.credentials}"}, "Could not remove this file")
    if not run("delete from attachments where id = :id and user_id = :user_id returning id", {"id": attachment_id, "user_id": user_id}):
        raise HTTPException(404, "Attachment not found")
    return {"deleted": True}


@app.patch("/api/v1/attachments/{attachment_id}")
def update_attachment(attachment_id: UUID, body: AttachmentUpdate, user_id: str = Depends(current_user)):
    rows = run("update attachments set caption = :caption where id = :id and user_id = :user_id returning id, record_id, original_filename, mime_type, size_bytes, caption, created_at",
               {"caption": body.caption.strip(), "id": attachment_id, "user_id": user_id})
    if not rows:
        raise HTTPException(404, "Attachment not found")
    return rows[0]


@app.delete("/api/v1/account", status_code=204)
def delete_account(user_id: str = Depends(current_user), cred: HTTPAuthorizationCredentials | None = Depends(bearer)):
    if not cred:
        raise HTTPException(401, "Sign in again before deleting your account")
    try:
        encoded = cred.credentials.split(".")[1]
        payload = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
        authenticated_at = int(payload["auth_time"])
    except (IndexError, KeyError, ValueError, json.JSONDecodeError):
        raise HTTPException(403, "Sign in again before deleting your account")
    if time.time() - authenticated_at > 300:
        raise HTTPException(403, "Sign in again before deleting your account")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not service_key:
        raise HTTPException(503, "Account deletion needs a server-side Supabase service key")
    headers = {"apikey": service_key, "Authorization": f"Bearer {service_key}"}
    paths = [row["storage_path"] for row in run("select storage_path from attachments where user_id = :id", {"id": user_id})]
    try:
        remove_private_files(paths, headers, "Could not remove private files; the account was not deleted")
        result = httpx.delete(f"{os.environ['SUPABASE_URL']}/auth/v1/admin/users/{user_id}", headers=headers, timeout=20)
        if result.status_code not in (200, 204):
            raise HTTPException(503, "Could not delete the account")
    except httpx.HTTPError:
        raise HTTPException(503, "Account deletion service unavailable")
    return Response(status_code=204)

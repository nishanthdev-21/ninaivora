from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    op.execute("alter table public.records add column tags text[] not null default '{}'")
    op.execute("alter table public.records add column pinned boolean not null default false")
    op.execute("alter table public.records add column status text not null default 'active'")
    op.execute("alter table public.records add column category text not null default ''")
    op.execute("alter table public.records add column schedule_days smallint[]")
    op.execute("alter table public.records add column start_day date")
    op.execute("alter table public.records add column end_day date")
    op.execute("alter table public.records add column mood_value smallint")
    op.execute("alter table public.records add column location text not null default ''")
    op.execute("create index records_pinned on public.records (user_id, pinned, day desc) where pinned")
    op.execute("create index records_parent on public.records (parent_id) where parent_id is not null")

    op.execute("""
    create table public.attachments (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references auth.users(id) on delete cascade,
        record_id uuid not null,
        storage_path text not null unique,
        original_filename text not null,
        mime_type text not null,
        size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
        caption text not null default '',
        created_at timestamptz not null default now(),
        foreign key (record_id, user_id) references public.records(id, user_id) on delete cascade
    )""")
    op.execute("create index attachments_record on public.attachments (user_id, record_id)")
    op.execute("alter table public.attachments enable row level security")
    op.execute("create policy attachment_owner on public.attachments using (auth.uid() = user_id) with check (auth.uid() = user_id)")

    op.execute("""
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('lifelog-attachments', 'lifelog-attachments', false, 20971520,
        array['image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain'])
    on conflict (id) do update set public = false, file_size_limit = 20971520,
        allowed_mime_types = excluded.allowed_mime_types
    """)
    op.execute("""
    create policy lifelog_private_upload on storage.objects for insert to authenticated
    with check (bucket_id = 'lifelog-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
    """)
    op.execute("""
    create policy lifelog_private_read on storage.objects for select to authenticated
    using (bucket_id = 'lifelog-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
    """)
    op.execute("""
    create policy lifelog_private_delete on storage.objects for delete to authenticated
    using (bucket_id = 'lifelog-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
    """)


def downgrade():
    op.execute("drop policy if exists lifelog_private_delete on storage.objects")
    op.execute("drop policy if exists lifelog_private_read on storage.objects")
    op.execute("drop policy if exists lifelog_private_upload on storage.objects")
    op.execute("delete from storage.buckets where id = 'lifelog-attachments'")
    op.execute("drop table public.attachments")
    op.execute("drop index public.records_parent")
    op.execute("drop index public.records_pinned")
    op.execute("alter table public.records drop column location, drop column mood_value, drop column end_day, drop column start_day, drop column schedule_days, drop column category, drop column status, drop column pinned, drop column tags")

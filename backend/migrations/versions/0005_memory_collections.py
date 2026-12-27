from alembic import op

revision = "0005"
down_revision = "0004"


def upgrade():
    op.execute("""
    create table if not exists public.memory_collections (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references auth.users(id) on delete cascade,
        name text not null check (length(trim(name)) between 1 and 80),
        description text not null default '',
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        unique (id, user_id),
        unique (user_id, name)
    )""")
    op.execute("alter table public.memory_collections enable row level security")
    op.execute("""
    do $$ begin
        if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'memory_collections' and policyname = 'collection_owner') then
            create policy collection_owner on public.memory_collections using (auth.uid() = user_id) with check (auth.uid() = user_id);
        end if;
    end $$
    """)
    op.execute("alter table public.records add column if not exists collection_id uuid")
    op.execute("""
    do $$ begin
        if not exists (select 1 from pg_constraint where conname = 'records_collection_owner' and conrelid = 'public.records'::regclass) then
            alter table public.records add constraint records_collection_owner
            foreign key (collection_id, user_id) references public.memory_collections(id, user_id);
        end if;
    end $$
    """)


def downgrade():
    op.execute("alter table public.records drop constraint if exists records_collection_owner")
    op.execute("alter table public.records drop column if exists collection_id")
    op.execute("drop table if exists public.memory_collections")

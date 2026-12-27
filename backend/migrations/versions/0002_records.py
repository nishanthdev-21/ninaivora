from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade():
    op.execute("""
    create table public.records (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references auth.users(id) on delete cascade,
        kind text not null check (kind in ('journal','memory','habit','habit_log','goal','mood','event')),
        title text not null,
        body text not null default '',
        day date not null,
        done boolean not null default false,
        parent_id uuid,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        unique (id, user_id),
        foreign key (parent_id, user_id) references public.records (id, user_id) on delete cascade
    )""")
    op.execute("create index records_list on public.records (user_id, kind, day desc)")
    op.execute("create unique index one_log_per_day on public.records (parent_id, day) where kind = 'habit_log'")
    op.execute("alter table public.records enable row level security")
    op.execute("create policy own_rows on public.records using (auth.uid() = user_id) with check (auth.uid() = user_id)")


def downgrade():
    op.execute("drop table public.records")

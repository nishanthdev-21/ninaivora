from alembic import op

revision = "0001"
down_revision = None


def upgrade():
    op.execute("""
    create table public.profiles (
        id uuid primary key references auth.users(id) on delete cascade,
        display_name text not null default '',
        timezone text not null default 'UTC',
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
    )""")
    op.execute("alter table public.profiles enable row level security")
    op.execute("alter table public.alembic_version enable row level security")
    op.execute("create policy own_select on public.profiles for select using (auth.uid() = id)")
    op.execute("create policy own_update on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id)")
    op.execute("""
    create function public.create_profile() returns trigger
    language plpgsql security definer set search_path = '' as $$
    begin
        insert into public.profiles (id) values (new.id);
        return new;
    end $$""")
    op.execute("create trigger on_auth_user_created after insert on auth.users for each row execute function public.create_profile()")
    op.execute("insert into public.profiles (id) select id from auth.users")


def downgrade():
    op.execute("drop trigger on_auth_user_created on auth.users")
    op.execute("drop function public.create_profile()")
    op.execute("drop table public.profiles")

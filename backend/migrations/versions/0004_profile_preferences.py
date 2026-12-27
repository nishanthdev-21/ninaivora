from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade():
    op.execute("alter table public.profiles add column preferred_date_format text not null default 'MMM d, yyyy'")
    op.execute("alter table public.profiles add column theme text not null default 'system'")


def downgrade():
    op.execute("alter table public.profiles drop column theme, drop column preferred_date_format")

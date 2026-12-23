"""guest email is no longer unique

Anyone can type any email when booking, so an unproven one gets its own guest record.

Revision ID: a83d5e0f6b17
Revises: 328ebba22d82
Create Date: 2026-12-23

"""
from typing import Sequence, Union

from alembic import op

revision: str = "a83d5e0f6b17"
down_revision: Union[str, Sequence[str], None] = "328ebba22d82"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_constraint("guests_email_key", "guests", type_="unique")
    op.create_index(op.f("ix_guests_email"), "guests", ["email"], unique=False)


def downgrade() -> None:
    # Fails if two guests share an email by then: merge them first.
    op.drop_index(op.f("ix_guests_email"), table_name="guests")
    op.create_unique_constraint("guests_email_key", "guests", ["email"])

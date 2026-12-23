"""keep what the guest asked for with the booking

Revision ID: c41f7b92d0e8
Revises: a83d5e0f6b17
Create Date: 2026-12-23

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c41f7b92d0e8"
down_revision: Union[str, Sequence[str], None] = "a83d5e0f6b17"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("bookings", sa.Column("wishes", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("bookings", "wishes")

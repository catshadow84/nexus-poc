"""add rooms catalog

Revision ID: f7d4b0c25e69
Revises: e6c3a9b14d58
Create Date: 2026-12-12 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f7d4b0c25e69"
down_revision: Union[str, None] = "e6c3a9b14d58"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "rooms",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("number", sa.String(), nullable=False),
        sa.Column("floor", sa.Integer(), nullable=False),
        sa.Column("room_type", sa.String(), nullable=False),
        sa.Column("beds", sa.String(), nullable=False),
        sa.Column("max_guests", sa.Integer(), nullable=False),
        sa.Column("size_m2", sa.Integer(), nullable=False),
        sa.Column("view", sa.String(), nullable=False),
        sa.Column("amenities", sa.JSON(), nullable=True),
        sa.Column("photo_key", sa.String(), nullable=True),
        sa.Column("has_devices", sa.Boolean(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("number"),
    )


def downgrade() -> None:
    op.drop_table("rooms")

"""add staff notifications

Revision ID: 328ebba22d82
Revises: f7d4b0c25e69
Create Date: 2026-12-17 03:10:06.361395

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '328ebba22d82'
down_revision: Union[str, Sequence[str], None] = 'f7d4b0c25e69'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Staff alerts: a room needs cleaning, an issue was reported."""
    op.create_table('staff_notifications',
    sa.Column('id', sa.String(), nullable=False),
    sa.Column('role', sa.String(), nullable=False),
    sa.Column('kind', sa.String(), nullable=False),
    sa.Column('room_id', sa.String(), nullable=False),
    sa.Column('title', sa.String(), nullable=False),
    sa.Column('body', sa.String(), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_staff_notifications_created_at'), 'staff_notifications', ['created_at'], unique=False)
    op.create_index(op.f('ix_staff_notifications_role'), 'staff_notifications', ['role'], unique=False)
    op.create_table('staff_notification_seen',
    sa.Column('staff_id', sa.String(), nullable=False),
    sa.Column('seen_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['staff_id'], ['staff_users.id'], ),
    sa.PrimaryKeyConstraint('staff_id')
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('staff_notification_seen')
    op.drop_index(op.f('ix_staff_notifications_role'), table_name='staff_notifications')
    op.drop_index(op.f('ix_staff_notifications_created_at'), table_name='staff_notifications')
    op.drop_table('staff_notifications')

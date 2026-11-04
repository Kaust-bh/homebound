"""update_odd_semester_endsem_date_to_nov_28

Revision ID: 851917965c56
Revises: d8f31b2e5a7c
Create Date: 2026-11-04 13:12:14.710140

"""
from typing import Sequence, Union

from alembic import context, op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '851917965c56'
down_revision: Union[str, Sequence[str], None] = 'd8f31b2e5a7c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Correct MIT Manipal odd-semester end-semester examination end date to 28 November 2026, inclusive."""
    update_sql = (
        "UPDATE central_calendar_events "
        "SET end_date = '2026-11-28', "
        "notes = 'Calendar marks End Semester Exams Start on Nov 14 and End on Nov 28 (inclusive).', "
        "description = 'Calendar marks End Semester Exams Start on Nov 14 and End on Nov 28 (inclusive).' "
        "WHERE id = 'mit-2026-27-018'"
    )

    if context.is_offline_mode():
        op.execute(sa.text(update_sql))
        return

    bind = op.get_bind()

    # 1. Validate that the event exists and is unique before updating
    check_stmt = sa.text(
        "SELECT COUNT(*) FROM central_calendar_events WHERE id = :event_id"
    )
    count = bind.execute(check_stmt, {"event_id": "mit-2026-27-018"}).scalar()
    if count == 0:
        raise ValueError(
            "Target event 'mit-2026-27-018' not found in central_calendar_events. Aborting migration."
        )
    if count > 1:
        raise ValueError(
            f"Expected exactly 1 event with id 'mit-2026-27-018', found {count}. Aborting migration."
        )

    # 2. Update exact event ID to end on 2026-11-28 inclusive
    result = bind.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET end_date = '2026-11-28', "
            "notes = 'Calendar marks End Semester Exams Start on Nov 14 and End on Nov 28 (inclusive).', "
            "description = 'Calendar marks End Semester Exams Start on Nov 14 and End on Nov 28 (inclusive).' "
            "WHERE id = :event_id"
        ),
        {"event_id": "mit-2026-27-018"},
    )
    if result.rowcount != 1:
        raise ValueError(
            f"Expected UPDATE to affect exactly 1 row, affected {result.rowcount}. Aborting migration."
        )


def downgrade() -> None:
    """Restore previous odd-semester end-semester examination end date (27 November 2026)."""
    restore_sql = (
        "UPDATE central_calendar_events "
        "SET end_date = '2026-11-27', "
        "notes = 'Calendar marks End Semester Exams Start on Nov 14 and End on Nov 27 (Last Working Day).', "
        "description = 'Calendar marks End Semester Exams Start on Nov 14 and End on Nov 27 (Last Working Day).' "
        "WHERE id = 'mit-2026-27-018'"
    )

    if context.is_offline_mode():
        op.execute(sa.text(restore_sql))
        return

    bind = op.get_bind()

    # 1. Validate that the event exists and is unique before restoring
    check_stmt = sa.text(
        "SELECT COUNT(*) FROM central_calendar_events WHERE id = :event_id"
    )
    count = bind.execute(check_stmt, {"event_id": "mit-2026-27-018"}).scalar()
    if count == 0:
        raise ValueError(
            "Target event 'mit-2026-27-018' not found in central_calendar_events. Aborting downgrade."
        )
    if count > 1:
        raise ValueError(
            f"Expected exactly 1 event with id 'mit-2026-27-018', found {count}. Aborting downgrade."
        )

    # 2. Restore previous date 2026-11-27
    result = bind.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET end_date = '2026-11-27', "
            "notes = 'Calendar marks End Semester Exams Start on Nov 14 and End on Nov 27 (Last Working Day).', "
            "description = 'Calendar marks End Semester Exams Start on Nov 14 and End on Nov 27 (Last Working Day).' "
            "WHERE id = :event_id"
        ),
        {"event_id": "mit-2026-27-018"},
    )
    if result.rowcount != 1:
        raise ValueError(
            f"Expected UPDATE to affect exactly 1 row, affected {result.rowcount}. Aborting downgrade."
        )

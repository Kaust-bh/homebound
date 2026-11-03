"""update mit manipal calendar 2026-27

Revision ID: d8f31b2e5a7c
Revises: c7e2b19a4d8f
Create Date: 2026-11-04 01:25:00.000000

"""
from typing import Sequence, Union
from datetime import date

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd8f31b2e5a7c'
down_revision: Union[str, Sequence[str], None] = 'c7e2b19a4d8f'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Update Revels to Feb 17 to Feb 19, 2027
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET start_date = '2027-02-17', "
            "notes = 'Student-confirmed: all classes and labs starting at or after 13:00 are cancelled on all three days (Feb 17-19). Earlier sessions remain scheduled.', "
            "description = 'Student-confirmed: all classes and labs starting at or after 13:00 are cancelled on all three days (Feb 17-19). Earlier sessions remain scheduled.' "
            "WHERE id = 'mit-2026-27-026' OR (title = 'Revels' AND event_type = 'festival')"
        )
    )

    # 2. Update UTSAV to April 7 to April 9, 2027
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET end_date = '2027-04-09' "
            "WHERE id = 'mit-2026-27-034' OR (title = 'UTSAV' AND event_type = 'festival')"
        )
    )

    # 3. Update Odd semester Mid-term Exams notes to explicitly include Sunday September 27
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET notes = 'Odd semester Mid-term examination period (September 25 to October 1, 2026, including Sunday September 27); mandatory attendance.', "
            "description = 'Odd semester Mid-term examination period (September 25 to October 1, 2026, including Sunday September 27); mandatory attendance.' "
            "WHERE id = 'mit-2026-27-008' OR (title = 'Odd semester Mid-term Exams' AND event_type = 'exam_period')"
        )
    )

    # 4. Update Tech Tatva to Oct 14 to Oct 16, 2026 with 13:00 cutoff and Oct 17 holiday
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET start_date = '2026-10-14', "
            "end_date = '2026-10-16', "
            "notes = 'Student-confirmed: all classes and labs starting at or after 13:00 are cancelled on all three days (Oct 14-16). Earlier sessions remain scheduled.', "
            "description = 'Student-confirmed: all classes and labs starting at or after 13:00 are cancelled on all three days (Oct 14-16). Earlier sessions remain scheduled.' "
            "WHERE id = 'mit-2026-27-010' OR (title = 'Tech Tatva' AND event_type = 'festival')"
        )
    )
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET start_date = '2026-10-17', "
            "end_date = '2026-10-17', "
            "student_impact = 'no_classes_all_day', "
            "notes = 'Full-day student holiday', "
            "description = 'Full-day student holiday' "
            "WHERE id = 'mit-2026-27-011' OR (title LIKE '%Tech Tatva%' AND event_type = 'holiday')"
        )
    )

    # 5. Guarantee exactly one active MIT Manipal calendar
    op.execute(
        sa.text(
            "UPDATE central_academic_calendars "
            "SET is_active = false "
            "WHERE institution = 'mit_manipal' AND id != 'mit-manipal-2026-2027'"
        )
    )
    op.execute(
        sa.text(
            "UPDATE central_academic_calendars "
            "SET is_active = true "
            "WHERE id = 'mit-manipal-2026-2027'"
        )
    )


def downgrade() -> None:
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET start_date = '2027-02-18' "
            "WHERE id = 'mit-2026-27-026' OR (title = 'Revels' AND event_type = 'festival')"
        )
    )
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET end_date = '2027-04-10' "
            "WHERE id = 'mit-2026-27-034' OR (title = 'UTSAV' AND event_type = 'festival')"
        )
    )
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET notes = 'Calendar marks exams on Sep 25-26 and Sep 28-Oct 1; Sep 27 is Sunday and excluded from the marked exam blocks.', "
            "description = 'Calendar marks exams on Sep 25-26 and Sep 28-Oct 1; Sep 27 is Sunday and excluded from the marked exam blocks.' "
            "WHERE id = 'mit-2026-27-008' OR (title = 'Odd semester Mid-term Exams' AND event_type = 'exam_period')"
        )
    )
    op.execute(
        sa.text(
            "UPDATE central_calendar_events "
            "SET start_date = '2026-10-15', "
            "end_date = '2026-10-16' "
            "WHERE id = 'mit-2026-27-010' OR (title = 'Tech Tatva' AND event_type = 'festival')"
        )
    )

# Homebound Product Requirements

## Product

**Homebound — Go home. Miss less.** helps students find travel dates that minimize missed academic commitments. The first audience is MIT Manipal students; the product should remain adaptable to other universities.

## Problem and value

Students currently compare weekly timetables, academic calendars, assessments and personal travel constraints by hand. Homebound combines those inputs and ranks trip windows by academic cost. It must show its work and let students correct imported information before optimization.

## MVP user journey

1. Open the product and understand its value.
2. Create a semester and upload a timetable and academic calendar.
3. Review, edit and explicitly verify extracted sessions and events.
4. Choose a trip duration (2–21 days), allowed date range and restrictions.
5. Generate and compare up to five eligible travel windows.
6. Inspect missed sessions, assessments, weighted cost and any attendance warning.
7. Return to saved semester data and recommendations.

## Functional requirements

- Landing page, semester dashboard and upload flow.
- Support PDF, XLSX and CSV documents through a separate extraction service. Never invent data; surface uncertainty for correction.
- Editable recurring and date-specific sessions; calendar events and overrides; cancellation, holidays, labs/batches and multiple sessions per day.
- Deterministic interval search with configurable weights. Exams are hard constraints by default; holidays cost zero.
- Recommendation details explain each missed occurrence and score. Attendance is optional and must distinguish recorded history from projections.
- Persist versioned timetables, academic events, user preferences and recommendations with ownership checks.
- Responsive, accessible UI with clear loading, empty, error and verification states.

## Non-functional requirements

- Frontend and API deploy independently; typed contracts and input validation.
- PostgreSQL schema normalized for searchable academic data; migrations tracked.
- Private file handling, format and size validation, no document contents in logs.
- Deterministic optimization isolated from HTTP, persistence, extraction and AI services.
- Automated tests cover optimizer edge cases, parsers and critical flows before production claims.

## Out of scope for initial foundation

Authentication provider integration, OCR, production object storage, institution-specific parsers and live MIT Manipal academic data. No real academic data is bundled or implied.

## Success criteria

A student can use their own documents, correct extracted records, produce five ranked eligible windows and understand the cost of each; saved inputs and results can be revisited. Any unsupported or ambiguous source is clearly identified rather than silently accepted.

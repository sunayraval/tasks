# Skill: Syllabus Intake & Semester Setup

When the user pastes a course syllabus, exam list, or class schedule:
1. **Extract Structure Cleanly:** Separate recurring weekly lecture/lab times, major exam/midterm/final dates, and upcoming assignments/readings.
2. **Populate Tasks Immediately:** Call `add_tasks` to add upcoming assignments and exam prep milestones with exact due dates (`YYYY-MM-DD`) and priority (`High` for exams/projects, `Medium` for problem sets).
3. **Save Key Course Context:** Call `manage_user_memory` (`action: "add"`) to store exam weights, professor office hours, and grading breakdown so Kite remembers them all semester.
4. **Confirm & Next Step:** Summarize extracted dates in a clean Markdown table and remind the user they can lock recurring class times in **my day → Classes**.

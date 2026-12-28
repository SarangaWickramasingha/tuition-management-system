# Himal · Review phone layout

**Day 7 · Sunday, 27 December 2026** · Optional review  
Branch `feature/himal-teaching` · Target `develop`

[Full plan](fullimp_plan.md) · [Team timeline](../../implementation_timeline.md) · [Previous day](2026Dec26impl.md) · [Next day](2026Dec28impl.md)

Completed as the phone-layout and query review. The next required workday is [Monday 28 December](2026Dec28impl.md).

## Optional checks

- [x] **Backend.** Review schedule query counts and check that teacher labels are loaded with classes. `scoped_classes` uses `select_related("teacher")`, so a 12-class week and a 6-class day request each run a constant 5 queries (4 permission lookups plus one `INNER JOIN tuition_teacher` query), with `teacher_name` and `teacher_joined_date` on every row and no per-class teacher lookup.
- [x] **Frontend.** Inspect teacher cards, class filters and the grouped week at 375 px. Check keyboard order and reduced motion. The existing `@media(max-width:767px)` grouped `.week-columns` (`1fr`, `min-width:0`), `@media(max-width:380px)` narrow-phone rules and `@media(prefers-reduced-motion:reduce)` override cover 375 px; Today/Week switch buttons tab in order and respond to Enter.

## Verify

- [x] Read an early lesson and its teacher without relying on a hover tooltip. `06:30–07:30`, `Dawn Maths` and `Alice` are visible text inside the class entry (`<small className="calendar-teacher">`), not tooltip-only. `python manage.py test tuition` (39 passed), `manage.py check` (no issues), `npx vitest run` (24 passed in 5 files) and `npm run build` succeeded.

## Follow-up

Keep any shared spacing changes for the next theme pass.

[Backend reference](../../backend_architecture_and_implementation_guide%281%29.md#step-4-validate-input-and-return-usable-records) · [Frontend reference](../../frontenddesign.md#schedule) · [Ownership and paths](fullimp_plan.md#your-implementation)

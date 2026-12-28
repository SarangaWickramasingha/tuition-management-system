# Himal · Check time boundaries

**Day 6 · Saturday, 26 December 2026** · Optional review  
Branch `feature/himal-teaching` · Target `develop`

[Full plan](fullimp_plan.md) · [Team timeline](../../implementation_timeline.md) · [Previous day](2026Dec25impl.md) · [Next day](2026Dec27impl.md)

Completed as the time-boundary review. The next required workday is [Monday 28 December](2026Dec28impl.md).

## Optional checks

- [x] **Backend.** Check a day-only query and one-field time edits. Review how empty end times are serialized. `GET /api/classes/?day=monday` returns only Monday classes in stable start-time order (`15:00`, `20:30`, `21:30`). A `time`-only PATCH checks the saved end (200 for `20:45`, 400 for `22:00`), and an `end_time`-only PATCH accepts `21:45`, rejects `20:30` and clears with `null`. Empty end times serialize as `"end_time": null`.
- [x] **Frontend.** Inspect the schedule with two simultaneous classes and a class that crosses the old 21:00 boundary. `20:45–21:15` appears in full alongside `21:30–22:30`, while `17:00–18:30` and `17:30–19:00` render in separate lanes with an “Overlapping classes” label. Dashboard fixtures in `schedule.test.jsx` were made date-independent so Today’s count matches the returned records on any weekday.

## Verify

- [x] Confirm each class can be found by name and that the number shown matches the returned records. Schedule Today/Week counts and the class directory `X records` count equal the returned row count, with every class name rendered. `python manage.py test tuition` (38 passed), `python manage.py check` (no issues) and `npx vitest run` (23 passed in 5 files).

## Follow-up

Keep the `20:45–21:15`, `17:00–18:30` / `17:30–19:00` and `21:30–22:30` boundary examples available to Promod for the dashboard walkthrough.

[Backend reference](../../backend_architecture_and_implementation_guide%281%29.md#step-4-validate-input-and-return-usable-records) · [Frontend reference](../../frontenddesign.md#schedule) · [Ownership and paths](fullimp_plan.md#your-implementation)

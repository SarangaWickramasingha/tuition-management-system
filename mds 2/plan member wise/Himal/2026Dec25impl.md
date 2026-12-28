# Himal · Check teacher data

**Day 5 · Friday, 25 December 2026** · Optional review  
Branch `feature/himal-teaching` · Target `develop`

[Full plan](fullimp_plan.md) · [Team timeline](../../implementation_timeline.md) · [Previous day](2026Dec24impl.md) · [Next day](2026Dec26impl.md)

Completed as the Step 4 validation review. The next required workday is [Monday 28 December](2026Dec28impl.md).

## Optional checks

- [x] **Backend.** Review case-insensitive email matching and phone formatting. Verify how duplicates are returned to the form. `TeacherSerializer.validate_email` trims and lowercases the address and excludes the current instance on PATCH; `ProtectedRecordViewSet.handle_exception` also maps a unique-constraint `IntegrityError` to `{"email": ["A teacher with this email address already exists."]}` with HTTP 400. Phone validation accepts 9–15 digits with an optional `+`, spaces and hyphens, preserving leading zeroes.
- [x] **Frontend.** Review the card layout for long names, missing counts and a long subject label. The card wraps long names and subjects, keeps the initials from shrinking, and falls back to `0 assigned classes` through `row.class_count ?? 0`.

## Verify

- [x] Check a zero-class teacher and a teacher with classes spanning multiple result pages. `TeacherViewSet.get_queryset` orders by `("name", "pk")` for stable paging, and the annotated `class_count` stays correct at 25 classes across paged class results.
- [x] Run the review suites: `python manage.py test tuition.tests.test_teachers` (6 passed) and `npx vitest run src/tests/teachers.test.jsx` (2 passed).

## Follow-up

Commit `19b8fbd` (`review(teachers): harden duplicate handling, counts and card layout`). Keep any remaining count issues for the integration check.

[Backend reference](../../backend_architecture_and_implementation_guide%281%29.md#step-4-validate-input-and-return-usable-records) · [Frontend reference](../../frontenddesign.md#schedule) · [Ownership and paths](fullimp_plan.md#your-implementation)

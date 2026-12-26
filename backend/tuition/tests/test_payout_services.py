from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from tuition.models import Class, FeeRecord, Student, SystemSettings, Teacher
from tuition.models.audit import AuditEvent
from tuition.models.statement import Adjustment, Statement
from tuition.services.payouts import (
    AdjustmentConflictError,
    freeze,
    record_adjustment,
)


class PayoutStatementServiceTests(TestCase):
    def setUp(self):
        self.admin = get_user_model().objects.create_user(username="finance_admin", is_staff=True)
        self.teacher_a = Teacher.objects.create(
            name="Alice Teacher", subject="Maths", phone="0770000001", email="alice-stmt@example.com",
        )
        self.teacher_b = Teacher.objects.create(
            name="Bob Teacher", subject="Science", phone="0770000002", email="bob-stmt@example.com",
        )
        self.class_a = Class.objects.create(
            class_name="Maths A", grade="Grade 10", day_of_week="Monday",
            time="15:00", monthly_fee=Decimal("3000.00"), teacher=self.teacher_a,
        )
        self.class_a2 = Class.objects.create(
            class_name="Maths B", grade="Grade 11", day_of_week="Tuesday",
            time="16:00", monthly_fee=Decimal("2000.00"), teacher=self.teacher_a,
        )
        self.student_1 = Student.objects.create(
            student_id="ST101", full_name="Student One", grade="Grade 10", parent_phone="0771111111",
        )
        self.student_2 = Student.objects.create(
            student_id="ST102", full_name="Student Two", grade="Grade 10", parent_phone="0772222222",
        )
        self.student_1.classes.add(self.class_a, self.class_a2)
        self.student_2.classes.add(self.class_a)
        self.settings = SystemSettings.get_solo()

    def _fee(self, student, tuition_class, amount, status=FeeRecord.Status.PAID, month=12, year=2026):
        return FeeRecord.objects.create(
            student=student,
            tuition_class=tuition_class,
            month=month,
            year=year,
            amount=amount,
            status=status,
        )

    def test_freeze_creates_immutable_snapshot_with_two_decimal_strings_and_audit(self):
        paid_1 = self._fee(self.student_1, self.class_a, Decimal("3000.00"))
        self._fee(self.student_2, self.class_a, Decimal("3000.00"), status=FeeRecord.Status.UNPAID)
        self._fee(self.student_1, self.class_a, Decimal("3000.00"), month=11, year=2026)

        statement, created = freeze(
            actor=self.admin, teacher_id=self.teacher_a.pk, month=12, year=2026,
        )
        self.assertTrue(created)
        self.assertEqual(statement.teacher, self.teacher_a)
        self.assertEqual(statement.finalized_by, self.admin)
        self.assertEqual(statement.snapshot["teacher_id"], self.teacher_a.pk)
        self.assertEqual(statement.snapshot["teacher_name"], "Alice Teacher")
        self.assertEqual(statement.snapshot["year"], 2026)
        self.assertEqual(statement.snapshot["month"], 12)
        self.assertEqual(statement.snapshot["commission_percentage"], "5.00")
        self.assertEqual(statement.snapshot["currency"], "LKR")
        self.assertEqual(statement.snapshot["total_collected"], "3000.00")
        self.assertEqual(statement.snapshot["system_commission"], "150.00")
        self.assertEqual(statement.snapshot["teacher_payout"], "2850.00")
        self.assertEqual(statement.snapshot["payment_ids"], [paid_1.pk])
        self.assertEqual(len(statement.snapshot["classes"]), 2)

        event = AuditEvent.objects.get()
        self.assertEqual(event.action, "statement.finalized")
        self.assertEqual(event.entity, "Statement")
        self.assertEqual(event.entity_id, str(statement.pk))
        self.assertEqual(
            event.changes,
            {"month": "12", "year": "2026", "teacher_id": str(self.teacher_a.pk)},
        )

        # Mutating commission rate, currency, or reassigning the class must not alter the snapshot.
        self.settings.commission_percentage = Decimal("12.00")
        self.settings.currency = "USD"
        self.settings.save(update_fields=("commission_percentage", "currency"))
        self.class_a.teacher = self.teacher_b
        self.class_a.save(update_fields=("teacher",))

        statement.refresh_from_db()
        self.assertEqual(statement.snapshot["total_collected"], "3000.00")
        self.assertEqual(statement.snapshot["system_commission"], "150.00")
        self.assertEqual(statement.snapshot["teacher_payout"], "2850.00")
        self.assertEqual(statement.snapshot["commission_percentage"], "5.00")
        self.assertEqual(statement.snapshot["currency"], "LKR")
        self.assertEqual(statement.snapshot["payment_ids"], [paid_1.pk])

    def test_freeze_uses_per_class_half_even_rounding(self):
        self._fee(self.student_1, self.class_a, Decimal("0.10"))
        self._fee(self.student_1, self.class_a2, Decimal("0.10"))

        statement, created = freeze(
            actor=self.admin, teacher_id=self.teacher_a.pk, month=12, year=2026,
        )
        self.assertTrue(created)
        self.assertEqual(statement.snapshot["total_collected"], "0.20")
        self.assertEqual(statement.snapshot["system_commission"], "0.00")
        self.assertEqual(statement.snapshot["teacher_payout"], "0.20")

    def test_repeat_freeze_returns_existing_statement_without_duplicate_audit(self):
        self._fee(self.student_1, self.class_a, Decimal("3000.00"))
        first, first_created = freeze(
            actor=self.admin, teacher_id=self.teacher_a.pk, month=12, year=2026,
        )
        second, second_created = freeze(
            actor=self.admin, teacher_id=self.teacher_a.pk, month=12, year=2026,
        )
        self.assertTrue(first_created)
        self.assertFalse(second_created)
        self.assertEqual(first.pk, second.pk)
        self.assertEqual(Statement.objects.count(), 1)
        self.assertEqual(AuditEvent.objects.count(), 1)

    def test_audit_failure_rolls_back_statement_finalization(self):
        self._fee(self.student_1, self.class_a, Decimal("3000.00"))
        with patch("tuition.services.payouts.record_event", side_effect=RuntimeError("audit down")):
            with self.assertRaises(RuntimeError):
                freeze(actor=self.admin, teacher_id=self.teacher_a.pk, month=12, year=2026)
        self.assertEqual(Statement.objects.count(), 0)
        self.assertEqual(AuditEvent.objects.count(), 0)

    def test_record_adjustment_idempotency_and_conflict(self):
        statement, _ = freeze(
            actor=self.admin, teacher_id=self.teacher_a.pk, month=12, year=2026,
        )
        adj, created = record_adjustment(
            statement_id=statement.pk,
            actor=self.admin,
            amount="-50.00",
            reason="Correction of prior allocation",
            request_key="demo-12-01",
        )
        self.assertTrue(created)
        self.assertEqual(adj.amount, Decimal("-50.00"))
        self.assertEqual(adj.requester, self.admin)

        repeat, repeat_created = record_adjustment(
            statement_id=statement.pk,
            actor=self.admin,
            amount="-50",
            reason="Correction of prior allocation",
            request_key="demo-12-01",
        )
        self.assertFalse(repeat_created)
        self.assertEqual(repeat.pk, adj.pk)
        self.assertEqual(Adjustment.objects.count(), 1)

        with self.assertRaises(AdjustmentConflictError):
            record_adjustment(
                statement_id=statement.pk,
                actor=self.admin,
                amount="-75.00",
                reason="Correction of prior allocation",
                request_key="demo-12-01",
            )
        with self.assertRaises(AdjustmentConflictError):
            record_adjustment(
                statement_id=statement.pk,
                actor=self.admin,
                amount="-50.00",
                reason="Different reason",
                request_key="demo-12-01",
            )
        self.assertEqual(Adjustment.objects.count(), 1)

    def test_record_adjustment_rejects_non_finite_and_out_of_range_amounts(self):
        statement, _ = freeze(
            actor=self.admin, teacher_id=self.teacher_a.pk, month=12, year=2026,
        )
        invalid_amounts = (
            "NaN",
            "sNaN",
            "Infinity",
            "-Infinity",
            Decimal("NaN"),
            Decimal("Infinity"),
            Decimal("-Infinity"),
            "100000000.00",
            "-100000000.00",
            "99999999.999",
            "1e100",
        )
        for index, amount in enumerate(invalid_amounts):
            with self.subTest(amount=amount):
                with self.assertRaises(ValueError):
                    record_adjustment(
                        statement_id=statement.pk,
                        actor=self.admin,
                        amount=amount,
                        reason="Invalid amount check",
                        request_key=f"invalid-{index}",
                    )
        self.assertEqual(Adjustment.objects.count(), 0)

        max_pos, created_pos = record_adjustment(
            statement_id=statement.pk,
            actor=self.admin,
            amount="99999999.99",
            reason="Maximum positive adjustment",
            request_key="boundary-pos",
        )
        max_neg, created_neg = record_adjustment(
            statement_id=statement.pk,
            actor=self.admin,
            amount="-99999999.99",
            reason="Maximum negative adjustment",
            request_key="boundary-neg",
        )
        self.assertTrue(created_pos)
        self.assertTrue(created_neg)
        self.assertEqual(max_pos.amount, Decimal("99999999.99"))
        self.assertEqual(max_neg.amount, Decimal("-99999999.99"))

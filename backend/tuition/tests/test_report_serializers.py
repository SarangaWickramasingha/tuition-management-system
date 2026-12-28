from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import TestCase

from tuition.models import Class, FeeRecord, Student, SystemSettings, Teacher
from tuition.selectors.reports import get_statement_for_user
from tuition.serializers.report_serializer import AdjustmentSerializer, StatementSerializer
from tuition.services.payouts import freeze, record_adjustment


class ReportSerializerTests(TestCase):
    def setUp(self):
        User = get_user_model()
        admin_group = Group.objects.create(name="Administrators")
        self.admin = User.objects.create_user(username="ser_admin", is_staff=True)
        self.admin.groups.add(admin_group)
        self.teacher = Teacher.objects.create(
            name="Alice Teacher", subject="Maths", phone="0770000001", email="ser-alice@example.com",
        )
        self.course = Class.objects.create(
            class_name="Maths A", grade="Grade 10", day_of_week="Monday",
            time="15:00", monthly_fee=Decimal("3000.00"), teacher=self.teacher,
        )
        student = Student.objects.create(
            student_id="SER01", full_name="Serializer Student", grade="Grade 10", parent_phone="0771111111",
        )
        student.classes.add(self.course)
        self.fee = FeeRecord.objects.create(
            student=student, tuition_class=self.course, month=12, year=2026,
            amount=Decimal("3000.00"), status=FeeRecord.Status.PAID,
        )
        self.statement, _ = freeze(
            actor=self.admin, teacher_id=self.teacher.pk, month=12, year=2026,
        )
        self.adjustment, _ = record_adjustment(
            statement_id=self.statement.pk,
            actor=self.admin,
            amount="-50.00",
            reason="Correction of prior allocation",
            request_key="ser-adj-1",
        )

    def test_statement_serializer_outputs_snapshot_strings_and_adjustments_without_queries(self):
        # Change settings after finalization to confirm serializer never recomputes.
        settings = SystemSettings.get_solo()
        settings.commission_percentage = Decimal("20.00")
        settings.currency = "USD"
        settings.save(update_fields=("commission_percentage", "currency"))

        statement = get_statement_for_user(self.statement.pk, self.admin)
        with self.assertNumQueries(0):
            data = StatementSerializer(statement).data

        self.assertEqual(
            set(data.keys()),
            {
                "id",
                "teacher_id",
                "teacher_name",
                "year",
                "month",
                "snapshot",
                "finalized_by",
                "finalized_at",
                "adjustments",
            },
        )
        self.assertEqual(data["id"], self.statement.pk)
        self.assertEqual(data["teacher_id"], self.teacher.pk)
        self.assertEqual(data["teacher_name"], "Alice Teacher")
        self.assertEqual(data["finalized_by"], "ser_admin")
        self.assertEqual(data["snapshot"]["total_collected"], "3000.00")
        self.assertEqual(data["snapshot"]["system_commission"], "150.00")
        self.assertEqual(data["snapshot"]["teacher_payout"], "2850.00")
        self.assertEqual(data["snapshot"]["commission_percentage"], "5.00")
        self.assertEqual(data["snapshot"]["currency"], "LKR")
        self.assertEqual(data["snapshot"]["payment_ids"], [self.fee.pk])
        self.assertEqual(len(data["adjustments"]), 1)
        self.assertEqual(data["adjustments"][0]["id"], self.adjustment.pk)
        self.assertEqual(data["adjustments"][0]["statement"], self.statement.pk)
        self.assertEqual(data["adjustments"][0]["amount"], "-50.00")
        self.assertEqual(data["adjustments"][0]["reason"], "Correction of prior allocation")
        self.assertEqual(data["adjustments"][0]["requester"], "ser_admin")
        self.assertEqual(data["adjustments"][0]["request_key"], "ser-adj-1")

    def test_serializers_are_read_only(self):
        statement_ser = StatementSerializer(data={"month": 1, "year": 2027, "snapshot": {}})
        self.assertTrue(statement_ser.is_valid())
        self.assertEqual(statement_ser.validated_data, {})
        with self.assertRaises(NotImplementedError):
            statement_ser.save()

        adjustment_ser = AdjustmentSerializer(
            data={"statement": self.statement.pk, "amount": "10.00", "reason": "Hack", "request_key": "x"},
        )
        self.assertTrue(adjustment_ser.is_valid())
        self.assertEqual(adjustment_ser.validated_data, {})
        with self.assertRaises(NotImplementedError):
            adjustment_ser.save()

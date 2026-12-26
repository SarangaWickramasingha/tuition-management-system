from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from tuition.models import Class, FeeRecord, Student, SystemSettings, Teacher
from tuition.models.account import TeacherAccount
from tuition.models.audit import AuditEvent
from tuition.models.statement import Adjustment, Statement
from tuition.services.payouts import split_collection


class SplitCollectionTests(SimpleTestCase):
    def test_rounds_half_even_to_two_decimal_places(self):
        self.assertEqual(
            split_collection(Decimal("0.10"), Decimal("5.00")),
            (Decimal("0.00"), Decimal("0.10")),
        )
        self.assertEqual(
            split_collection(Decimal("0.30"), Decimal("5.00")),
            (Decimal("0.02"), Decimal("0.28")),
        )
        self.assertEqual(
            split_collection(Decimal("3000.00"), Decimal("5.00")),
            (Decimal("150.00"), Decimal("2850.00")),
        )

    def test_supports_zero_and_hundred_percent_rates(self):
        self.assertEqual(
            split_collection(Decimal("3000.00"), Decimal("0")),
            (Decimal("0.00"), Decimal("3000.00")),
        )
        self.assertEqual(
            split_collection(Decimal("3000.00"), Decimal("100")),
            (Decimal("3000.00"), Decimal("0.00")),
        )

    def test_rejects_invalid_rates(self):
        for rate in (Decimal("-0.01"), Decimal("100.01"), Decimal("-10"), Decimal("150")):
            with self.subTest(rate=rate):
                with self.assertRaises(ValueError):
                    split_collection(Decimal("1000.00"), rate)


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class PayoutPreviewReportTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.admin_group = Group.objects.create(name="Administrators")
        self.office_group = Group.objects.create(name="Office")

        self.admin = User.objects.create_user(username="report_admin", is_staff=True)
        self.admin.groups.add(self.admin_group)
        self.office = User.objects.create_user(username="report_office")
        self.office.groups.add(self.office_group)
        self.unassigned = User.objects.create_user(username="report_unassigned")

        self.teacher_a = Teacher.objects.create(
            name="Alice Teacher", subject="Maths", phone="0770000001", email="alice@example.com",
        )
        self.teacher_b = Teacher.objects.create(
            name="Bob Teacher", subject="Science", phone="0770000002", email="bob@example.com",
        )
        self.teacher_a_user = User.objects.create_user(username="teacher_alice")
        TeacherAccount.objects.create(user=self.teacher_a_user, teacher=self.teacher_a)

        self.class_a1 = Class.objects.create(
            class_name="Maths A", grade="Grade 10", day_of_week="Monday",
            time="15:00", monthly_fee=Decimal("3000.00"), teacher=self.teacher_a,
        )
        self.class_a2 = Class.objects.create(
            class_name="Maths B", grade="Grade 11", day_of_week="Tuesday",
            time="16:00", monthly_fee=Decimal("3000.00"), teacher=self.teacher_a,
        )
        self.class_b = Class.objects.create(
            class_name="Science A", grade="Grade 10", day_of_week="Wednesday",
            time="17:00", monthly_fee=Decimal("4000.00"), teacher=self.teacher_b,
        )

        self.student_1 = Student.objects.create(
            student_id="ST01", full_name="Student One", grade="Grade 10", parent_phone="0771111111",
        )
        self.student_2 = Student.objects.create(
            student_id="ST02", full_name="Student Two", grade="Grade 10", parent_phone="0772222222",
        )
        self.student_1.classes.add(self.class_a1, self.class_a2, self.class_b)
        self.student_2.classes.add(self.class_a1, self.class_b)

        self.period = {"month": 12, "year": 2026}
        self.settings = SystemSettings.get_solo()

    def _pay(self, student, tuition_class, amount, status=FeeRecord.Status.PAID, month=12, year=2026):
        return FeeRecord.objects.create(
            student=student,
            tuition_class=tuition_class,
            month=month,
            year=year,
            amount=amount,
            status=status,
        )

    def _summary(self, **params):
        return self.client.get("/api/fees/teacher-summary/", {**self.period, **params})

    def test_admin_sees_all_teachers_and_classes(self):
        self._pay(self.student_1, self.class_a1, Decimal("3000.00"))
        self._pay(self.student_1, self.class_b, Decimal("4000.00"))
        self.client.force_authenticate(self.admin)

        response = self._summary()
        self.assertEqual(response.status_code, 200)
        data = response.data
        self.assertEqual(data["month"], 12)
        self.assertEqual(data["year"], 2026)
        self.assertEqual(data["commission_percentage"], Decimal("5.00"))
        self.assertEqual(
            {row["class_id"] for row in data["classes"]},
            {self.class_a1.pk, self.class_a2.pk, self.class_b.pk},
        )
        self.assertEqual(
            {row["teacher_id"] for row in data["teachers"]},
            {self.teacher_a.pk, self.teacher_b.pk},
        )
        self.assertEqual(data["totals"], {
            "total_collected": Decimal("7000.00"),
            "system_commission": Decimal("350.00"),
            "teacher_payout": Decimal("6650.00"),
        })

    def test_teacher_sees_only_linked_classes_and_totals(self):
        self._pay(self.student_1, self.class_a1, Decimal("3000.00"))
        self._pay(self.student_2, self.class_b, Decimal("4000.00"))
        self.client.force_authenticate(self.teacher_a_user)

        response = self._summary()
        self.assertEqual(response.status_code, 200)
        data = response.data
        self.assertEqual(
            {row["class_id"] for row in data["classes"]},
            {self.class_a1.pk, self.class_a2.pk},
        )
        self.assertEqual(
            [row["teacher_id"] for row in data["teachers"]],
            [self.teacher_a.pk],
        )
        self.assertEqual(data["totals"], {
            "total_collected": Decimal("3000.00"),
            "system_commission": Decimal("150.00"),
            "teacher_payout": Decimal("2850.00"),
        })

    def test_unauthorized_and_unauthenticated_users_are_denied(self):
        response = self._summary()
        self.assertEqual(response.status_code, 403)

        for user in (self.office, self.unassigned):
            with self.subTest(user=user.username):
                self.client.force_authenticate(user)
                denied = self._summary()
                self.assertEqual(denied.status_code, 403)
                self.assertEqual(
                    denied.data,
                    {"detail": "You do not have permission to perform this action."},
                )

    def test_teacher_totals_sum_already_rounded_class_values(self):
        self._pay(self.student_1, self.class_a1, Decimal("0.10"))
        self._pay(self.student_1, self.class_a2, Decimal("0.10"))
        self.client.force_authenticate(self.teacher_a_user)

        response = self._summary()
        self.assertEqual(response.status_code, 200)
        # Each 0.10 * 5% = 0.005 rounds half-even to 0.00 per class; unrounded sum 0.20 * 5% would be 0.01.
        self.assertEqual(response.data["teachers"][0]["system_commission"], Decimal("0.00"))
        self.assertEqual(response.data["teachers"][0]["teacher_payout"], Decimal("0.20"))
        self.assertEqual(response.data["totals"]["system_commission"], Decimal("0.00"))
        self.assertEqual(response.data["totals"]["teacher_payout"], Decimal("0.20"))

    def test_zero_and_hundred_percent_commission_settings(self):
        self._pay(self.student_1, self.class_a1, Decimal("3000.00"))
        self.client.force_authenticate(self.admin)

        self.settings.commission_percentage = Decimal("0.00")
        self.settings.save(update_fields=("commission_percentage",))
        zero_data = self._summary().data
        self.assertEqual(zero_data["totals"]["system_commission"], Decimal("0.00"))
        self.assertEqual(zero_data["totals"]["teacher_payout"], Decimal("3000.00"))

        self.settings.commission_percentage = Decimal("100.00")
        self.settings.save(update_fields=("commission_percentage",))
        full_data = self._summary().data
        self.assertEqual(full_data["totals"]["system_commission"], Decimal("3000.00"))
        self.assertEqual(full_data["totals"]["teacher_payout"], Decimal("0.00"))

    def test_empty_period_returns_zero_totals_and_excludes_unpaid_and_other_periods(self):
        self._pay(self.student_1, self.class_a1, Decimal("3000.00"), status=FeeRecord.Status.UNPAID)
        self._pay(self.student_2, self.class_a1, Decimal("3000.00"), month=11, year=2026)
        self.client.force_authenticate(self.admin)

        response = self._summary()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["totals"], {
            "total_collected": Decimal("0.00"),
            "system_commission": Decimal("0.00"),
            "teacher_payout": Decimal("0.00"),
        })
        for row in response.data["classes"]:
            self.assertEqual(row["total_collected"], Decimal("0.00"))

    def test_independent_fee_aggregation_avoids_enrollment_multiplication(self):
        self.client.force_authenticate(self.admin)

        self._pay(self.student_1, self.class_a1, Decimal("3000.00"))
        first_data = self._summary().data
        first_row = next(row for row in first_data["classes"] if row["class_id"] == self.class_a1.pk)
        self.assertEqual(first_row["enrolled_students"], 2)
        self.assertEqual(first_row["total_collected"], Decimal("3000.00"))

        self._pay(self.student_2, self.class_a1, Decimal("3000.00"))
        second_data = self._summary().data
        second_row = next(row for row in second_data["classes"] if row["class_id"] == self.class_a1.pk)
        self.assertEqual(second_row["enrolled_students"], 2)
        self.assertEqual(second_row["total_collected"], Decimal("6000.00"))
        self.assertEqual(second_data["totals"]["total_collected"], Decimal("6000.00"))


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class StatementApiTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.admin_group = Group.objects.create(name="Administrators")
        self.office_group = Group.objects.create(name="Office")

        self.admin = User.objects.create_user(username="stmt_admin", is_staff=True)
        self.admin.groups.add(self.admin_group)
        self.office = User.objects.create_user(username="stmt_office")
        self.office.groups.add(self.office_group)
        self.unassigned = User.objects.create_user(username="stmt_unassigned")

        self.teacher_a = Teacher.objects.create(
            name="Alice Teacher", subject="Maths", phone="0770000001", email="api-alice@example.com",
        )
        self.teacher_b = Teacher.objects.create(
            name="Bob Teacher", subject="Science", phone="0770000002", email="api-bob@example.com",
        )
        self.teacher_a_user = User.objects.create_user(username="api_teacher_a")
        self.teacher_b_user = User.objects.create_user(username="api_teacher_b")
        TeacherAccount.objects.create(user=self.teacher_a_user, teacher=self.teacher_a)
        TeacherAccount.objects.create(user=self.teacher_b_user, teacher=self.teacher_b)

        self.class_a = Class.objects.create(
            class_name="Maths A", grade="Grade 10", day_of_week="Monday",
            time="15:00", monthly_fee=Decimal("3000.00"), teacher=self.teacher_a,
        )
        self.class_b = Class.objects.create(
            class_name="Science A", grade="Grade 10", day_of_week="Tuesday",
            time="16:00", monthly_fee=Decimal("4000.00"), teacher=self.teacher_b,
        )
        student = Student.objects.create(
            student_id="API01", full_name="API Student", grade="Grade 10", parent_phone="0771111111",
        )
        student.classes.add(self.class_a, self.class_b)
        self.fee_a = FeeRecord.objects.create(
            student=student, tuition_class=self.class_a, month=12, year=2026,
            amount=Decimal("3000.00"), status=FeeRecord.Status.PAID,
        )
        self.fee_b = FeeRecord.objects.create(
            student=student, tuition_class=self.class_b, month=12, year=2026,
            amount=Decimal("4000.00"), status=FeeRecord.Status.PAID,
        )
        self.settings = SystemSettings.get_solo()

    def _finalize(self, teacher_id, month=12, year=2026):
        return self.client.post(
            "/api/statements/finalize/",
            {"teacher_id": teacher_id, "month": month, "year": year},
            format="json",
        )

    def test_statement_list_permissions_and_reassignment_scoping(self):
        self.client.force_authenticate(self.admin)
        stmt_a = self._finalize(self.teacher_a.pk)
        stmt_b = self._finalize(self.teacher_b.pk)
        self.assertEqual(stmt_a.status_code, 201)
        self.assertEqual(stmt_b.status_code, 201)

        # Reassign Alice's class to Bob after closing Alice's statement.
        self.class_a.teacher = self.teacher_b
        self.class_a.save(update_fields=("teacher",))

        admin_list = self.client.get("/api/statements/")
        self.assertEqual(admin_list.status_code, 200)
        self.assertEqual(len(admin_list.data), 2)

        filtered = self.client.get(
            "/api/statements/", {"month": "12", "year": "2026", "teacher_id": str(self.teacher_a.pk)},
        )
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual([row["id"] for row in filtered.data], [stmt_a.data["id"]])

        self.client.force_authenticate(self.teacher_a_user)
        alice_list = self.client.get("/api/statements/")
        self.assertEqual(alice_list.status_code, 200)
        self.assertEqual([row["id"] for row in alice_list.data], [stmt_a.data["id"]])

        self.client.force_authenticate(self.teacher_b_user)
        bob_list = self.client.get("/api/statements/")
        self.assertEqual(bob_list.status_code, 200)
        self.assertEqual([row["id"] for row in bob_list.data], [stmt_b.data["id"]])

        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/statements/").status_code, 403)
        for user in (self.office, self.unassigned):
            with self.subTest(user=user.username):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get("/api/statements/").status_code, 403)

    def test_finalize_is_idempotent_admin_only_and_immutable(self):
        for user in (self.office, self.unassigned, self.teacher_a_user):
            with self.subTest(user=user.username):
                self.client.force_authenticate(user)
                self.assertEqual(self._finalize(self.teacher_a.pk).status_code, 403)

        self.client.force_authenticate(self.admin)
        self.assertEqual(self._finalize(999999).status_code, 400)
        self.assertEqual(self._finalize(self.teacher_a.pk, month=13).status_code, 400)
        self.assertEqual(self._finalize(self.teacher_a.pk, year=1999).status_code, 400)

        first = self._finalize(self.teacher_a.pk)
        self.assertEqual(first.status_code, 201)
        self.assertEqual(first.data["teacher_id"], self.teacher_a.pk)
        self.assertEqual(first.data["snapshot"]["total_collected"], "3000.00")
        self.assertEqual(first.data["snapshot"]["system_commission"], "150.00")
        self.assertEqual(first.data["snapshot"]["teacher_payout"], "2850.00")
        self.assertEqual(first.data["snapshot"]["commission_percentage"], "5.00")
        self.assertEqual(first.data["snapshot"]["currency"], "LKR")
        self.assertEqual(first.data["snapshot"]["payment_ids"], [self.fee_a.pk])

        # Change commission rate and repeat finalization.
        self.settings.commission_percentage = Decimal("15.00")
        self.settings.save(update_fields=("commission_percentage",))

        repeat = self._finalize(self.teacher_a.pk)
        self.assertEqual(repeat.status_code, 200)
        self.assertEqual(repeat.data["id"], first.data["id"])
        self.assertEqual(repeat.data["snapshot"]["commission_percentage"], "5.00")
        self.assertEqual(repeat.data["snapshot"]["teacher_payout"], "2850.00")
        self.assertEqual(Statement.objects.count(), 1)
        self.assertEqual(AuditEvent.objects.count(), 1)

    def test_finalize_rolls_back_when_audit_write_fails(self):
        self.client.force_authenticate(self.admin)
        with patch("tuition.services.payouts.record_event", side_effect=RuntimeError("audit down")):
            with self.assertRaises(RuntimeError):
                self._finalize(self.teacher_a.pk)
        self.assertEqual(Statement.objects.count(), 0)
        self.assertEqual(AuditEvent.objects.count(), 0)

    def test_adjustments_permissions_idempotency_conflict_and_validation(self):
        self.client.force_authenticate(self.admin)
        statement_id = self._finalize(self.teacher_a.pk).data["id"]
        url = f"/api/statements/{statement_id}/adjustments/"
        payload = {
            "amount": "-50.00",
            "reason": "Correction of prior allocation",
            "request_key": "demo-12-01",
        }

        for user in (self.office, self.unassigned, self.teacher_a_user):
            with self.subTest(user=user.username):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.post(url, payload, format="json").status_code, 403)

        self.client.force_authenticate(self.admin)
        first = self.client.post(url, payload, format="json")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(first.data["statement"], statement_id)
        self.assertEqual(first.data["amount"], "-50.00")
        self.assertEqual(first.data["request_key"], "demo-12-01")

        repeat = self.client.post(url, payload, format="json")
        self.assertEqual(repeat.status_code, 200)
        self.assertEqual(repeat.data["id"], first.data["id"])
        self.assertEqual(Adjustment.objects.count(), 1)

        conflict = self.client.post(url, {**payload, "amount": "-75.00"}, format="json")
        self.assertEqual(conflict.status_code, 409)
        self.assertIn("detail", conflict.data)

        for bad in (
            {**payload, "amount": "NaN", "request_key": "bad-nan"},
            {**payload, "amount": "100000000.00", "request_key": "bad-max"},
            {**payload, "reason": " ", "request_key": "bad-reason"},
            {**payload, "request_key": ""},
        ):
            with self.subTest(bad=bad):
                self.assertEqual(self.client.post(url, bad, format="json").status_code, 400)

        self.assertEqual(
            self.client.post("/api/statements/999999/adjustments/", payload, format="json").status_code,
            404,
        )

    def test_finalize_rejects_floats_booleans_and_decimal_strings(self):
        self.client.force_authenticate(self.admin)
        invalid_payloads = (
            {"teacher_id": float(self.teacher_a.pk), "month": 12, "year": 2026},
            {"teacher_id": self.teacher_a.pk + 0.9, "month": 12, "year": 2026},
            {"teacher_id": self.teacher_a.pk, "month": 12.0, "year": 2026},
            {"teacher_id": self.teacher_a.pk, "month": 12.7, "year": 2026},
            {"teacher_id": self.teacher_a.pk, "month": 12, "year": 2026.0},
            {"teacher_id": self.teacher_a.pk, "month": 12, "year": 2026.5},
            {"teacher_id": True, "month": 12, "year": 2026},
            {"teacher_id": self.teacher_a.pk, "month": True, "year": 2026},
            {"teacher_id": self.teacher_a.pk, "month": 12, "year": False},
            {"teacher_id": "2.9", "month": 12, "year": 2026},
            {"teacher_id": self.teacher_a.pk, "month": "12.0", "year": 2026},
            {"teacher_id": self.teacher_a.pk, "month": 12, "year": "2026.5"},
        )
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                response = self.client.post("/api/statements/finalize/", payload, format="json")
                self.assertEqual(response.status_code, 400)
        self.assertEqual(Statement.objects.count(), 0)

        # Valid integer strings continue to be accepted.
        valid = self.client.post(
            "/api/statements/finalize/",
            {"teacher_id": str(self.teacher_a.pk), "month": "12", "year": "2026"},
            format="json",
        )
        self.assertEqual(valid.status_code, 201)
        self.assertEqual(valid.data["teacher_id"], self.teacher_a.pk)

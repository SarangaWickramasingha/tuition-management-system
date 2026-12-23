from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from tuition.models import Class, FeeRecord, Student, SystemSettings, Teacher
from tuition.models.account import TeacherAccount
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

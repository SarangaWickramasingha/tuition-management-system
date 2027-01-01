from datetime import date
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from tuition.models import Class, FeeRecord, Student, Teacher
from tuition.models.audit import AuditEvent


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class ChargeCreationTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user("office")
        user.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.client.force_authenticate(user)
        teacher = Teacher.objects.create(
            name="Teacher", email="teacher@example.test", phone="0770000001", subject="Maths",
        )
        self.course = Class.objects.create(
            class_name="Maths", grade="Grade 10", day_of_week="Monday",
            time="15:00", monthly_fee="3000.00", teacher=teacher,
        )
        self.student = Student.objects.create(
            student_id="ST07", full_name="Student Test", grade="Grade 10", parent_phone="0770000002",
        )
        self.student.classes.add(self.course)
        self.payload = {
            "student": self.student.pk, "tuition_class": self.course.pk,
            "month": 12, "year": 2026, "amount": "2750.50", "status": "Unpaid",
        }

    def test_create_keeps_submitted_amount_after_class_price_change(self):
        response = self.client.post("/api/fees/", self.payload, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.course.monthly_fee = Decimal("3500.00")
        self.course.save(update_fields=("monthly_fee",))
        fee = FeeRecord.objects.get(pk=response.data["id"])
        self.assertEqual(fee.amount, Decimal("2750.50"))
        self.assertEqual(fee.status, FeeRecord.Status.UNPAID)

    def test_duplicate_billing_key_returns_400_and_keeps_single_row(self):
        first = self.client.post("/api/fees/", self.payload, format="json")
        duplicate = self.client.post("/api/fees/", self.payload, format="json")
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("non_field_errors", duplicate.data)
        self.assertEqual(FeeRecord.objects.count(), 1)

    def test_new_charge_requires_current_enrollment(self):
        self.student.classes.clear()
        response = self.client.post("/api/fees/", self.payload, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("tuition_class", response.data)

    def test_invalid_period_and_negative_amount_are_rejected(self):
        for changes in ({"month": 13}, {"year": 2201}, {"amount": "-1.00"}):
            with self.subTest(changes=changes):
                response = self.client.post("/api/fees/", {**self.payload, **changes}, format="json")
                self.assertEqual(response.status_code, 400)

    def test_payment_retry_same_date_is_idempotent_and_different_date_conflicts(self):
        created = self.client.post("/api/fees/", self.payload, format="json")
        fee_id = created.data["id"]
        first = self.client.patch(f"/api/fees/{fee_id}/", {"status": "Paid", "paid_date": "2026-12-21"}, format="json")
        retry = self.client.patch(f"/api/fees/{fee_id}/", {"status": "Paid", "paid_date": "2026-12-21"}, format="json")
        with self.assertLogs("tuition.events", level="INFO") as events:
            conflict = self.client.patch(f"/api/fees/{fee_id}/", {"status": "Paid", "paid_date": "2026-12-22"}, format="json")
        self.assertEqual([first.status_code, retry.status_code, conflict.status_code], [200, 200, 409])
        self.assertEqual(conflict.data["current"]["paid_date"], "2026-12-21")
        self.assertEqual([(entry.event_code, entry.http_status) for entry in events.records], [
            ("fee.payment_conflict", 409),
        ])
        self.assertEqual(AuditEvent.objects.filter(action="fee.paid", entity_id=str(fee_id)).count(), 1)

    def test_audit_failure_rolls_payment_back(self):
        created = self.client.post("/api/fees/", self.payload, format="json")
        fee_id = created.data["id"]
        with patch("tuition.services.payments.record_event", side_effect=RuntimeError("audit down")):
            with self.assertRaises(RuntimeError):
                self.client.patch(f"/api/fees/{fee_id}/", {"status": "Paid", "paid_date": "2026-12-21"}, format="json")
        fee = FeeRecord.objects.get(pk=fee_id)
        self.assertEqual(fee.status, FeeRecord.Status.UNPAID)
        self.assertIsNone(fee.paid_date)
        self.assertFalse(AuditEvent.objects.filter(action="fee.paid").exists())

    def test_legacy_settlement_and_patch_share_one_payment_across_reports(self):
        created = self.client.post("/api/fees/", self.payload, format="json")
        self.assertEqual(created.status_code, 201)
        fee_id = created.data["id"]
        with patch("tuition.views.fee_views.timezone.localdate", return_value=date(2026, 12, 21)):
            legacy = self.client.post("/api/fees/record-payment/", self.payload, format="json")
        self.assertEqual(legacy.status_code, 200)
        self.assertEqual(legacy.data["id"], fee_id)
        payment = {"status": "Paid", "paid_date": "2026-12-21"}
        retry = self.client.patch(f"/api/fees/{fee_id}/", payment, format="json")
        self.assertEqual(retry.status_code, 200)
        self.assertEqual(retry.data["amount"], self.payload["amount"])
        self.assertEqual(AuditEvent.objects.filter(action="fee.paid").count(), 1)

        register = self.client.get("/api/fees/?page=1&status=Paid").data
        self.assertEqual(register["count"], 1)
        self.assertEqual(register["total_amount"], self.payload["amount"])
        dashboard = self.client.get("/api/dashboard/").data
        self.assertEqual(dashboard["paid_fees_count"], 1)
        self.assertEqual(dashboard["unpaid_fees_count"], 0)
        self.assertEqual(dashboard["paid_amount"], Decimal(self.payload["amount"]))

        report_url = "/api/fees/teacher-summary/?month=12&year=2026"
        self.assertEqual(self.client.get(report_url).status_code, 403)
        admin = get_user_model().objects.create_user("report_admin", is_staff=True)
        admin.groups.add(Group.objects.get_or_create(name="Administrators")[0])
        reports = APIClient()
        reports.force_authenticate(admin)
        summary = reports.get(report_url)
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.data["totals"]["total_collected"], dashboard["paid_amount"])


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class FeeRegisterPagingTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user("fee-register-office")
        user.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.client.force_authenticate(user)
        teacher = Teacher.objects.create(
            name="Register Teacher", email="register@example.test", phone="0770000003", subject="Maths",
        )
        self.course = Class.objects.create(
            class_name="Register Maths", grade="Grade 10", day_of_week="Monday",
            time="15:00", monthly_fee="100.00", teacher=teacher,
        )
        self.students = [
            Student.objects.create(
                student_id=f"RG{index:03d}", full_name=f"Register Student {index:02d}",
                grade="Grade 10", parent_phone="0770000004",
            )
            for index in range(55)
        ]
        for index, student in enumerate(self.students):
            month, year = ((12, 2026) if index % 2 == 0 else (1, 2027))
            FeeRecord.objects.create(
                student=student, tuition_class=self.course, month=month, year=year,
                amount=Decimal("100.00"), status=FeeRecord.Status.UNPAID,
            )

    def test_paged_register_keeps_full_filtered_total_across_december(self):
        pages = [
            self.client.get(f"/api/fees/?from_period=2026-12&to_period=2027-01&page={page}&page_size=20")
            for page in (1, 2, 3)
        ]
        self.assertEqual([response.status_code for response in pages], [200, 200, 200])
        self.assertEqual([len(response.data["results"]) for response in pages], [20, 20, 15])
        for response in pages:
            self.assertEqual(response.data["count"], 55)
            self.assertEqual(response.data["total_amount"], "5500.00")
        self.assertEqual(pages[0].data["results"][0]["year"], 2027)

    def test_reversed_and_invalid_period_ranges_return_400(self):
        for query in (
            "from_period=2027-01&to_period=2026-12",
            "from_period=2026-13",
            "to_period=1999-12",
        ):
            with self.subTest(query=query):
                response = self.client.get(f"/api/fees/?{query}&page=1&page_size=20")
                self.assertEqual(response.status_code, 400)

    def test_dashboard_includes_unpaid_fees_beyond_the_register_page(self):
        register = self.client.get("/api/fees/?status=Unpaid&page=1&page_size=10")
        dashboard = self.client.get("/api/dashboard/")
        self.assertEqual(register.status_code, 200)
        self.assertEqual(dashboard.status_code, 200)
        self.assertEqual(len(register.data["results"]), 10)
        self.assertEqual(len(dashboard.data["unpaid_fees"]), 55)
        self.assertEqual(dashboard.data["unpaid_fees_count"], 55)
        self.assertEqual(dashboard.data["unpaid_amount"], Decimal("5500.00"))

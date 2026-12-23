from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from tuition.models import Class, FeeRecord, Student, Teacher
from tuition.models.audit import AuditEvent


def set_up_clients(self):
    users = get_user_model().objects
    office = users.create_user(username="office")
    office.groups.add(Group.objects.get_or_create(name="Office")[0])
    self.client.force_authenticate(office)
    admin = users.create_user(username="report_admin", is_staff=True)
    admin.groups.add(Group.objects.get_or_create(name="Administrators")[0])
    self.report_client = APIClient()
    self.report_client.force_authenticate(admin)


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class FeeWorkflowTests(APITestCase):
    def setUp(self):
        set_up_clients(self)
        self.teacher = Teacher.objects.create(
            name="Test Teacher", email="teacher@example.com", phone="0770000001", subject="Maths",
        )
        self.course = Class.objects.create(
            class_name="Maths", grade="Grade 10", day_of_week="Monday",
            time="15:00", monthly_fee="3000.00", teacher=self.teacher,
        )
        self.students = []
        for code in ["ST01", "ST02"]:
            student = Student.objects.create(
                student_id=code, full_name=f"Student {code}", grade="Grade 10", parent_phone="0770000002",
            )
            student.classes.add(self.course)
            self.students.append(student)
        today = timezone.localdate()
        self.period = {"month": today.month, "year": today.year}
        self.payload = {
            "student": self.students[0].pk, "tuition_class": self.course.pk,
            "amount": "3000.00", **self.period,
        }

    def dashboard(self):
        return self.client.get("/api/dashboard/").data

    def create_fee(self, **changes):
        response = self.client.post("/api/fees/", {**self.payload, **changes}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response.data["id"]

    def test_enrollments_alone_have_no_balance(self):
        data = self.dashboard()
        self.assertEqual(data["total_fees_count"], 0)
        self.assertEqual(data["unpaid_amount"], 0)
        self.assertEqual(data["unpaid_fees"], [])
        self.assertEqual(self.client.get("/api/fees/tracker/", self.period).data, [])

    def test_office_cannot_view_teacher_payouts(self):
        self.create_fee(status="Paid")
        response = self.client.get("/api/fees/teacher-summary/", self.period)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {"detail": "You do not have permission to perform this action."})

    def test_deleting_a_fee_audits_its_original_identifier(self):
        fee_id = self.create_fee()
        self.assertEqual(self.client.delete(f"/api/fees/{fee_id}/").status_code, 204)
        event = AuditEvent.objects.get(action="record.deleted")
        self.assertEqual((event.entity, event.entity_id), ("FeeRecord", str(fee_id)))

    def test_payout_counts_each_payment_once_even_when_amounts_match(self):
        for count, student in enumerate(self.students, start=1):
            self.create_fee(student=student.pk, status="Paid")
            summary = self.report_client.get("/api/fees/teacher-summary/", self.period).data
            self.assertEqual(summary["classes"][0]["enrolled_students"], 2)
            for row in [summary["totals"], summary["teachers"][0], summary["classes"][0]]:
                self.assertEqual(row["total_collected"], 3000 * count)
                self.assertEqual(row["system_commission"], 150 * count)
                self.assertEqual(row["teacher_payout"], 2850 * count)

    def test_saved_fees_survive_price_change_and_unenrollment(self):
        fee_id = self.create_fee(amount="2100.75")
        self.course.monthly_fee = Decimal("3500.00")
        self.course.save()
        self.students[0].classes.clear()
        self.assertEqual(self.dashboard()["unpaid_amount"], Decimal("2100.75"))
        response = self.client.patch(
            f"/api/fees/{fee_id}/", {"status": "Paid", "paid_date": "2025-04-10"}, format="json",
        )
        self.assertEqual(response.status_code, 200)
        tracker = self.client.get("/api/fees/tracker/", self.period).data
        self.assertEqual([fee["id"] for fee in tracker], [fee_id])
        self.assertEqual(tracker[0]["paid_date"], "2025-04-10")
        self.assertEqual(self.dashboard()["paid_amount"], Decimal("2100.75"))
        self.assertEqual(self.dashboard()["unpaid_fees_count"], 0)
        summary = self.report_client.get("/api/fees/teacher-summary/", self.period).data
        self.assertEqual(summary["totals"]["total_collected"], Decimal("2100.75"))

    def test_teacher_summary_excludes_unpaid_and_other_periods(self):
        self.create_fee()
        self.create_fee(student=self.students[1].pk, status="Paid", year=self.period["year"] - 1)
        summary = self.report_client.get("/api/fees/teacher-summary/", self.period).data
        self.assertEqual(summary["totals"]["total_collected"], 0)
        self.assertEqual(self.dashboard()["paid_amount"], 3000)
        self.assertEqual(self.dashboard()["unpaid_amount"], 3000)

    def test_duplicates_and_new_fees_without_enrollment_are_rejected(self):
        self.create_fee()
        duplicate = self.client.post("/api/fees/", self.payload, format="json")
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("non_field_errors", duplicate.data)
        self.students[1].classes.clear()
        invalid = self.client.post("/api/fees/", {**self.payload, "student": self.students[1].pk}, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("tuition_class", invalid.data)

    def test_dashboard_includes_every_unpaid_fee_across_periods(self):
        ids = {self.create_fee(month=month, year=2024) for month in range(1, 13)}
        self.create_fee(status="Paid", year=2025, month=1)
        data = self.dashboard()
        self.assertEqual(data["total_fees_count"], 13)
        self.assertEqual(data["unpaid_fees_count"], 12)
        self.assertEqual(data["unpaid_amount"], 36000)
        self.assertEqual({row["id"] for row in data["unpaid_fees"]}, ids)

    def test_linked_objects_return_conflict_and_keep_records(self):
        self.create_fee()
        for resource, obj in [("teachers", self.teacher), ("students", self.students[0]), ("classes", self.course)]:
            with self.subTest(resource=resource):
                response = self.client.delete(f"/api/{resource}/{obj.pk}/")
                self.assertEqual(response.status_code, 409)
                self.assertIn("detail", response.data)
                self.assertTrue(type(obj).objects.filter(pk=obj.pk).exists())
        self.assertEqual(FeeRecord.objects.count(), 1)
        self.assertFalse(AuditEvent.objects.filter(action="record.deleted").exists())
        self.assertEqual(self.client.delete(f"/api/students/{self.students[1].pk}/").status_code, 204)
        event = AuditEvent.objects.get(action="record.deleted")
        self.assertEqual(event.actor.username, "office")
        self.assertEqual((event.entity, event.entity_id), ("Student", str(self.students[1].pk)))
        self.assertEqual(event.changes, {})

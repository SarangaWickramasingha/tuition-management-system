from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import override_settings
from rest_framework.test import APITestCase

from tuition.models import Class, Student, Teacher


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class ClassApiTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(username="office")
        user.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.client.force_authenticate(user)
        self.teacher = Teacher.objects.create(
            name="Test Teacher", email="teacher@example.com", phone="0770000001", subject="Maths",
        )
        self.other_teacher = Teacher.objects.create(
            name="Other Teacher", email="other@example.com", phone="0770000002", subject="Science",
        )
        self.course = Class.objects.create(
            class_name="Maths", grade="Grade 10", day_of_week="Monday",
            time="15:00", end_time="16:30", monthly_fee="3000.00", teacher=self.teacher,
        )

    def payload(self, **changes):
        data = {
            "class_name": self.course.class_name,
            "grade": self.course.grade,
            "day_of_week": self.course.day_of_week,
            "time": self.course.time,
            "end_time": self.course.end_time,
            "monthly_fee": self.course.monthly_fee,
            "teacher": self.teacher.pk,
        }
        data.update(changes)
        return data

    def test_patch_can_clear_end_time(self):
        response = self.client.patch(f"/api/classes/{self.course.pk}/", {"end_time": None}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.course.refresh_from_db()
        self.assertIsNone(self.course.end_time)

    def test_rejects_end_time_before_start(self):
        response = self.client.patch(
            f"/api/classes/{self.course.pk}/", {"time": "15:00", "end_time": "14:59"}, format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("end_time", response.data)

    def test_rejects_negative_fee(self):
        response = self.client.patch(f"/api/classes/{self.course.pk}/", {"monthly_fee": "-1.00"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("monthly_fee", response.data)

    def test_rejects_grade_change_when_student_grade_conflicts(self):
        student = Student.objects.create(
            student_id="ST01", full_name="Student One", grade="Grade 10", parent_phone="0770000003",
        )
        student.classes.add(self.course)

        response = self.client.patch(f"/api/classes/{self.course.pk}/", {"grade": "Grade 11"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("grade", response.data)
        self.course.refresh_from_db()
        self.assertEqual(self.course.grade, "Grade 10")

    def test_allows_grade_change_when_enrolled_students_match(self):
        student = Student.objects.create(
            student_id="ST02", full_name="Student Two", grade="Grade 10", parent_phone="0770000004",
        )
        student.classes.add(self.course)
        student.grade = "Grade 11"
        student.save()

        response = self.client.patch(f"/api/classes/{self.course.pk}/", {"grade": "Grade 11"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.course.refresh_from_db()
        self.assertEqual(self.course.grade, "Grade 11")

    def test_rejects_invalid_teacher_or_day(self):
        response = self.client.patch(f"/api/classes/{self.course.pk}/", {"teacher": 999999}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("teacher", response.data)

        response = self.client.patch(f"/api/classes/{self.course.pk}/", {"day_of_week": "Funday"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("day_of_week", response.data)

    def test_class_with_saved_fees_cannot_be_deleted(self):
        student = Student.objects.create(
            student_id="ST03", full_name="Student Three", grade="Grade 10", parent_phone="0770000005",
        )
        student.classes.add(self.course)
        self.client.post("/api/fees/", {
            "student": student.pk, "tuition_class": self.course.pk, "month": 12, "year": 2026, "amount": "3000.00", "status": "Unpaid",
        }, format="json")

        response = self.client.delete(f"/api/classes/{self.course.pk}/")
        self.assertEqual(response.status_code, 409)
        self.assertTrue(Class.objects.filter(pk=self.course.pk).exists())

    def test_price_edit_does_not_change_saved_fee(self):
        student = Student.objects.create(
            student_id="ST04", full_name="Student Four", grade="Grade 10", parent_phone="0770000006",
        )
        student.classes.add(self.course)
        fee = self.client.post("/api/fees/", {
            "student": student.pk, "tuition_class": self.course.pk, "month": 12, "year": 2026, "amount": "3000.00", "status": "Unpaid",
        }, format="json").data

        response = self.client.patch(f"/api/classes/{self.course.pk}/", {"monthly_fee": "3500.00"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)

        fee_response = self.client.get(f"/api/fees/{fee['id']}/")
        self.assertEqual(fee_response.status_code, 200)
        self.assertEqual(str(fee_response.data["amount"]), "3000.00")

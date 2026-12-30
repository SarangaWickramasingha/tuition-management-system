from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import override_settings
from rest_framework.pagination import PageNumberPagination
from rest_framework.test import APITestCase

from tuition.models import Class, Teacher
from tuition.models.account import TeacherAccount
from tuition.models.audit import AuditEvent
from tuition.views.class_views import ClassViewSet


class SmallClassPagination(PageNumberPagination):
    page_size = 10


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class TeacherDataReviewTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(username="office")
        user.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.client.force_authenticate(user)
        self.teacher = Teacher.objects.create(
            name="Review Teacher", email="review@example.com", phone="0771234567", subject="Mathematics",
        )

    def payload(self, **changes):
        data = {
            "name": "New Teacher", "subject": "Physics",
            "email": "new@example.com", "phone": "+94 77 234 5678",
        }
        data.update(changes)
        return data

    def test_zero_class_teacher_reports_zero(self):
        response = self.client.get("/api/teachers/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["class_count"], 0)

    def test_class_count_stays_correct_when_classes_span_pages(self):
        for index in range(25):
            Class.objects.create(
                class_name=f"Class {index}", grade="Grade 10", day_of_week="Monday",
                time=f"{8 + index // 6:02d}:{(index % 6) * 10:02d}", monthly_fee="3000.00",
                teacher=self.teacher,
            )
        with patch.object(ClassViewSet, "pagination_class", SmallClassPagination):
            first_page = self.client.get("/api/classes/?page=1")
            self.assertEqual(first_page.status_code, 200)
            self.assertEqual(first_page.data["count"], 25)
            self.assertEqual(len(first_page.data["results"]), 10)
            teachers = self.client.get("/api/teachers/")
            detail = self.client.get(f"/api/teachers/{self.teacher.pk}/")

        self.assertEqual(teachers.status_code, 200)
        self.assertEqual(teachers.data[0]["class_count"], 25)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["class_count"], 25)

    def test_duplicate_email_is_case_insensitive_and_returned_for_the_form(self):
        response = self.client.post("/api/teachers/", self.payload(email="  REVIEW@EXAMPLE.COM "), format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.data)
        self.assertEqual(response.data["email"], ["A teacher with this email address already exists."])

    def test_unique_constraint_race_returns_field_error_for_the_form(self):
        with patch("tuition.serializers.teacher_serializer.TeacherSerializer.validate_email", side_effect=lambda value: value.strip().lower()):
            response = self.client.post("/api/teachers/", self.payload(email="REVIEW@example.com"), format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data, {"email": "A teacher with this email address already exists."})

    def test_patch_can_keep_own_email_but_rejects_another_teacher_email(self):
        other = Teacher.objects.create(
            name="Other Teacher", email="other@example.com", phone="0772345678", subject="Chemistry",
        )
        same = self.client.patch(f"/api/teachers/{self.teacher.pk}/", {"email": "REVIEW@example.com"}, format="json")
        self.assertEqual(same.status_code, 200, same.data)
        self.assertEqual(same.data["email"], "review@example.com")

        clash = self.client.patch(f"/api/teachers/{self.teacher.pk}/", {"email": "Other@Example.com"}, format="json")
        self.assertEqual(clash.status_code, 400)
        self.assertIn("email", clash.data)
        self.assertEqual(Teacher.objects.get(pk=other.pk).email, "other@example.com")

    def test_phone_formatting_accepts_common_styles_and_preserves_leading_zero(self):
        local = self.client.post("/api/teachers/", self.payload(phone="077-987-6543"), format="json")
        self.assertEqual(local.status_code, 201, local.data)
        self.assertEqual(local.data["phone"], "077-987-6543")

        international = self.client.post("/api/teachers/", self.payload(email="intl@example.com", phone="+94 77 987 6543"), format="json")
        self.assertEqual(international.status_code, 201, international.data)
        self.assertEqual(international.data["phone"], "+94 77 987 6543")

        invalid = self.client.post("/api/teachers/", self.payload(email="bad@example.com", phone="12345"), format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("phone", invalid.data)


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class TeacherReassignmentAndPagingTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="office")
        self.user.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.client.force_authenticate(self.user)
        self.source = Teacher.objects.create(
            name="Source Teacher", email="source@example.com", phone="0770000101", subject="Maths",
        )
        self.target = Teacher.objects.create(
            name="Target Teacher", email="target@example.com", phone="0770000102", subject="Science",
        )
        self.first = Class.objects.create(
            class_name="Morning Maths", grade="Grade 10", day_of_week="Monday",
            time="08:00", end_time="09:00", monthly_fee="3000.00", teacher=self.source,
        )
        self.second = Class.objects.create(
            class_name="Evening Maths", grade="Grade 11", day_of_week="Monday",
            time="16:00", end_time="17:00", monthly_fee="3000.00", teacher=self.source,
        )

    def test_opt_in_pagination_preserves_assigned_counts_across_pages(self):
        for index in range(20):
            Teacher.objects.create(
                name=f"Extra Teacher {index:02d}", email=f"extra{index}@example.com",
                phone=f"07700002{index:02d}", subject="Physics",
            )

        first = self.client.get("/api/teachers/?page=1&page_size=20")
        second = self.client.get("/api/teachers/?page=2&page_size=20")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first.data["count"], 22)
        self.assertEqual(len(first.data["results"]), 20)
        self.assertEqual(len(second.data["results"]), 2)
        self.assertIsNotNone(first.data["next"])
        self.assertIsNone(second.data["next"])

        rows = list(first.data["results"]) + list(second.data["results"])
        source_row = next(row for row in rows if row["id"] == self.source.pk)
        self.assertEqual(source_row["class_count"], 2)
        self.assertEqual(next(row for row in rows if row["id"] == self.target.pk)["class_count"], 0)

    def test_protected_delete_is_resolved_by_audited_reassignment(self):
        blocked = self.client.delete(f"/api/teachers/{self.source.pk}/")
        self.assertEqual(blocked.status_code, 409)

        response = self.client.post(
            f"/api/teachers/{self.source.pk}/reassign-classes/", {"teacher": self.target.pk}, format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, {"reassigned": 2, "teacher": self.target.pk, "teacher_name": self.target.name})
        self.first.refresh_from_db()
        self.second.refresh_from_db()
        self.assertEqual(self.first.teacher_id, self.target.pk)
        self.assertEqual(self.second.teacher_id, self.target.pk)
        # Audit values are strings. Read the full JSON so SQLite cannot coerce a numeric ID.
        events = AuditEvent.objects.filter(action="classes.reassigned", entity="Class")
        self.assertCountEqual(
            [(event.entity_id, event.changes["teacher_id"]) for event in events],
            [(str(course.pk), str(self.target.pk)) for course in (self.first, self.second)],
        )

        deleted = self.client.delete(f"/api/teachers/{self.source.pk}/")
        self.assertEqual(deleted.status_code, 204)
        self.assertTrue(AuditEvent.objects.filter(action="record.deleted", entity="Teacher", entity_id=str(self.source.pk)).exists())

    def test_reassignment_rejects_invalid_targets_and_denies_teacher_account(self):
        same = self.client.post(
            f"/api/teachers/{self.source.pk}/reassign-classes/", {"teacher": self.source.pk}, format="json",
        )
        self.assertEqual(same.status_code, 400)
        self.assertIn("teacher", same.data)

        missing = self.client.post(
            f"/api/teachers/{self.source.pk}/reassign-classes/", {}, format="json",
        )
        self.assertEqual(missing.status_code, 400)
        self.assertIn("teacher", missing.data)

        unknown = self.client.post(
            f"/api/teachers/{self.source.pk}/reassign-classes/", {"teacher": 999999}, format="json",
        )
        self.assertEqual(unknown.status_code, 400)
        self.assertIn("teacher", unknown.data)

        linked_user = get_user_model().objects.create_user(username="tutor")
        TeacherAccount.objects.create(user=linked_user, teacher=self.source)
        self.client.force_authenticate(linked_user)
        denied = self.client.post(
            f"/api/teachers/{self.source.pk}/reassign-classes/", {"teacher": self.target.pk}, format="json",
        )
        self.assertEqual(denied.status_code, 403)

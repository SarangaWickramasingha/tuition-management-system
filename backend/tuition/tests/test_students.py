from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import IntegrityError, transaction
from django.test import override_settings
from rest_framework.test import APITestCase

from tuition.models import Class, Student, Teacher


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class StudentEnrollmentTests(APITestCase):
    def setUp(self):
        office = get_user_model().objects.create_user(username="office_students")
        office.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.client.force_authenticate(office)

        self.teacher = Teacher.objects.create(
            name="Test Teacher",
            email="teacher.students@example.com",
            phone="0770000001",
            subject="Maths",
        )
        self.g10_maths = Class.objects.create(
            class_name="Maths 10",
            grade="Grade 10",
            day_of_week="Monday",
            time="15:00",
            monthly_fee="3000.00",
            teacher=self.teacher,
        )
        self.g10_science = Class.objects.create(
            class_name="Science 10",
            grade="Grade 10",
            day_of_week="Wednesday",
            time="16:00",
            monthly_fee="3200.00",
            teacher=self.teacher,
        )
        self.g11_maths = Class.objects.create(
            class_name="Maths 11",
            grade="Grade 11",
            day_of_week="Friday",
            time="15:30",
            monthly_fee="3500.00",
            teacher=self.teacher,
        )

    def create_student(self, **overrides):
        payload = {
            "student_id": "ST07",
            "full_name": "Nethmi Perera",
            "grade": "Grade 10",
            "parent_phone": "0770000002",
            "address": "12 Lake Road",
        }
        payload.update(overrides)
        return self.client.post("/api/students/", payload, format="json")

    def test_register_without_classes_and_preserve_code_case(self):
        response = self.create_student(student_id="  ST07  ", full_name="  Nethmi Perera  ")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["student_id"], "ST07")
        self.assertEqual(response.data["full_name"], "Nethmi Perera")
        self.assertEqual(response.data["classes"], [])
        self.assertTrue(response.data["joined_date"])

    def test_enroll_in_two_grade_10_classes_and_block_grade_only_patch(self):
        created = self.create_student(classes=[self.g10_maths.pk, self.g10_science.pk])
        self.assertEqual(created.status_code, 201, created.data)
        student_pk = created.data["id"]
        self.assertCountEqual(created.data["classes"], [self.g10_maths.pk, self.g10_science.pk])

        blocked = self.client.patch(
            f"/api/students/{student_pk}/",
            {"grade": "Grade 11"},
            format="json",
        )
        self.assertEqual(blocked.status_code, 400)
        self.assertEqual(blocked.data["classes"], ["Resolve classes outside this grade."])

        student = Student.objects.get(pk=student_pk)
        self.assertEqual(student.grade, "Grade 10")
        self.assertCountEqual(list(student.classes.values_list("pk", flat=True)), [self.g10_maths.pk, self.g10_science.pk])

    def test_patch_grade_with_explicit_empty_classes_clears_enrollment(self):
        created = self.create_student(classes=[self.g10_maths.pk, self.g10_science.pk])
        student_pk = created.data["id"]

        cleared = self.client.patch(
            f"/api/students/{student_pk}/",
            {"grade": "Grade 11", "classes": []},
            format="json",
        )
        self.assertEqual(cleared.status_code, 200, cleared.data)
        self.assertEqual(cleared.data["id"], student_pk)
        self.assertEqual(cleared.data["grade"], "Grade 11")
        self.assertEqual(cleared.data["classes"], [])

    def test_patch_grade_with_compatible_new_grade_class_succeeds(self):
        created = self.create_student(classes=[self.g10_maths.pk])
        student_pk = created.data["id"]

        moved = self.client.patch(
            f"/api/students/{student_pk}/",
            {"grade": "Grade 11", "classes": [self.g11_maths.pk]},
            format="json",
        )
        self.assertEqual(moved.status_code, 200, moved.data)
        self.assertEqual(moved.data["grade"], "Grade 11")
        self.assertEqual(moved.data["classes"], [self.g11_maths.pk])

    def test_patch_name_alone_preserves_existing_enrollments(self):
        created = self.create_student(classes=[self.g10_maths.pk, self.g10_science.pk])
        student_pk = created.data["id"]

        renamed = self.client.patch(
            f"/api/students/{student_pk}/",
            {"full_name": "Nethmi Silva"},
            format="json",
        )
        self.assertEqual(renamed.status_code, 200, renamed.data)
        self.assertEqual(renamed.data["full_name"], "Nethmi Silva")
        self.assertCountEqual(renamed.data["classes"], [self.g10_maths.pk, self.g10_science.pk])

    def test_editing_only_classes_still_enforces_grade_and_student_field_rules(self):
        created = self.create_student(classes=[self.g10_maths.pk])
        student_pk = created.data["id"]

        bad_class = self.client.patch(
            f"/api/students/{student_pk}/",
            {"classes": [self.g11_maths.pk]},
            format="json",
        )
        self.assertEqual(bad_class.status_code, 400)
        self.assertEqual(bad_class.data["classes"], ["Resolve classes outside this grade."])

        # Simulate a legacy row with an invalid phone number: editing only classes must still enforce phone validation.
        Student.objects.filter(pk=student_pk).update(parent_phone="123")
        invalid_existing = self.client.patch(
            f"/api/students/{student_pk}/",
            {"classes": [self.g10_science.pk]},
            format="json",
        )
        self.assertEqual(invalid_existing.status_code, 400)
        self.assertIn("parent_phone", invalid_existing.data)

    def test_duplicate_student_code_case_insensitive_returns_field_error(self):
        first = self.create_student(student_id="ST07")
        self.assertEqual(first.status_code, 201)

        duplicate = self.create_student(student_id="st07", full_name="Other Student")
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("student_id", duplicate.data)

        # Updating the same student with its own code still succeeds.
        same = self.client.patch(
            f"/api/students/{first.data['id']}/",
            {"student_id": "ST07", "full_name": "Updated Student"},
            format="json",
        )
        self.assertEqual(same.status_code, 200, same.data)

    def test_database_constraint_blocks_case_insensitive_duplicate_and_view_maps_race(self):
        Student.objects.create(
            student_id="ST07",
            full_name="Existing Student",
            grade="Grade 10",
            parent_phone="0770000002",
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Student.objects.create(
                    student_id="st07",
                    full_name="Duplicate Student",
                    grade="Grade 10",
                    parent_phone="0770000003",
                )

        with patch(
            "tuition.serializers.student_serializer.StudentSerializer.validate_student_id",
            side_effect=lambda value: value,
        ):
            raced = self.create_student(student_id="st07", full_name="Raced Student")
        self.assertEqual(raced.status_code, 400)
        self.assertIn("student_id", raced.data)

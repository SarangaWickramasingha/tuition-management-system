from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import override_settings
from rest_framework.test import APITestCase

from tuition.models import Class, Student, Teacher
from tuition.models.account import TeacherAccount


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


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class ClassScheduleScopeTests(APITestCase):
    def setUp(self):
        self.office = get_user_model().objects.create_user(username="office")
        self.office.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.teacher_user = get_user_model().objects.create_user(username="tutor")
        self.teacher = Teacher.objects.create(
            name="Alice Tutor", email="alice@example.com", phone="0770000011", subject="Maths",
        )
        self.other_teacher = Teacher.objects.create(
            name="Ben Tutor", email="ben@example.com", phone="0770000012", subject="Science",
        )
        TeacherAccount.objects.create(user=self.teacher_user, teacher=self.teacher)

        self.early = Class.objects.create(
            class_name="Dawn Maths", grade="Grade 10", day_of_week="Monday",
            time="06:30", end_time="07:30", monthly_fee="2000.00", teacher=self.teacher,
        )
        self.late = Class.objects.create(
            class_name="Evening Science", grade="Grade 11", day_of_week="Monday",
            time="21:30", end_time="22:30", monthly_fee="3000.00", teacher=self.other_teacher,
        )
        self.start_only = Class.objects.create(
            class_name="Start Only", grade="Grade 10", day_of_week="Monday",
            time="15:00", end_time=None, monthly_fee="1500.00", teacher=self.teacher,
        )
        self.tuesday = Class.objects.create(
            class_name="Tuesday Maths", grade="Grade 10", day_of_week="Tuesday",
            time="09:00", end_time="10:00", monthly_fee="2000.00", teacher=self.teacher,
        )

    def test_office_gets_whole_week_in_stable_time_order(self):
        self.client.force_authenticate(self.office)
        response = self.client.get("/api/classes/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [(row["id"], row["time"]) for row in response.data],
            [(self.early.pk, "06:30:00"), (self.start_only.pk, "15:00:00"), (self.late.pk, "21:30:00"), (self.tuesday.pk, "09:00:00")],
        )
        start_only = next(row for row in response.data if row["id"] == self.start_only.pk)
        self.assertIsNone(start_only["end_time"])
        self.assertEqual(start_only["teacher_name"], self.teacher.name)
        self.assertEqual(start_only["grade"], "Grade 10")

    def test_grade_and_day_filters_are_case_insensitive_and_combined(self):
        self.client.force_authenticate(self.office)
        response = self.client.get("/api/classes/?grade=grade%2010&day=monday")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["id"] for row in response.data], [self.early.pk, self.start_only.pk])

    def test_equal_start_times_keep_stable_order(self):
        same_time = Class.objects.create(
            class_name="Another Start Only", grade="Grade 10", day_of_week="Monday",
            time="15:00", end_time=None, monthly_fee="1500.00", teacher=self.other_teacher,
        )
        self.client.force_authenticate(self.office)
        response = self.client.get("/api/classes/?day=Monday")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["id"] for row in response.data],
            [self.early.pk, min(self.start_only.pk, same_time.pk), max(self.start_only.pk, same_time.pk), self.late.pk],
        )

    def test_teacher_scope_applies_before_filters_and_blocks_writes(self):
        self.client.force_authenticate(self.teacher_user)
        response = self.client.get("/api/classes/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["id"] for row in response.data], [self.early.pk, self.start_only.pk, self.tuesday.pk])

        filtered = self.client.get("/api/classes/?day=monday&grade=Grade%2010")
        self.assertEqual([row["id"] for row in filtered.data], [self.early.pk, self.start_only.pk])

        self.assertEqual(self.client.get(f"/api/classes/{self.late.pk}/").status_code, 404)
        self.assertEqual(self.client.get(f"/api/classes/{self.start_only.pk}/").status_code, 200)

        payload = {
            "class_name": "New Class", "grade": "Grade 10", "day_of_week": "Monday",
            "time": "16:00", "monthly_fee": "1000.00", "teacher": self.teacher.pk,
        }
        self.assertEqual(self.client.post("/api/classes/", payload, format="json").status_code, 403)
        self.assertEqual(self.client.patch(f"/api/classes/{self.start_only.pk}/", {"time": "16:00"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"/api/classes/{self.start_only.pk}/").status_code, 403)

    def test_unassigned_account_cannot_read_classes(self):
        unassigned = get_user_model().objects.create_user(username="nobody")
        self.client.force_authenticate(unassigned)
        self.assertEqual(self.client.get("/api/classes/").status_code, 403)



@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class ClassTimeBoundaryReviewTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(username="office")
        user.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.client.force_authenticate(user)
        self.teacher = Teacher.objects.create(
            name="Boundary Teacher", email="boundary@example.com", phone="0770000091", subject="Maths",
        )
        self.course = Class.objects.create(
            class_name="Evening Maths", grade="Grade 10", day_of_week="Monday",
            time="20:30", end_time="21:30", monthly_fee="3000.00", teacher=self.teacher,
        )

    def test_day_only_query_returns_named_classes_in_time_order_with_null_end(self):
        Class.objects.create(
            class_name="Late Science", grade="Grade 11", day_of_week="Monday",
            time="21:30", end_time="22:30", monthly_fee="3000.00", teacher=self.teacher,
        )
        Class.objects.create(
            class_name="Start Only", grade="Grade 9", day_of_week="Monday",
            time="15:00", end_time=None, monthly_fee="1500.00", teacher=self.teacher,
        )
        Class.objects.create(
            class_name="Tuesday Maths", grade="Grade 10", day_of_week="Tuesday",
            time="09:00", end_time="10:00", monthly_fee="2000.00", teacher=self.teacher,
        )

        response = self.client.get("/api/classes/?day=monday")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["class_name"] for row in response.data], ["Start Only", "Evening Maths", "Late Science"])
        self.assertEqual([row["time"] for row in response.data], ["15:00:00", "20:30:00", "21:30:00"])
        self.assertIsNone(response.data[0]["end_time"])
        self.assertEqual(response.data[1]["end_time"], "21:30:00")
        self.assertEqual(response.data[2]["end_time"], "22:30:00")

    def test_start_only_edit_checks_the_saved_end_time(self):
        response = self.client.patch(f"/api/classes/{self.course.pk}/", {"time": "20:45"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["time"], "20:45:00")
        self.assertEqual(response.data["end_time"], "21:30:00")

        invalid = self.client.patch(f"/api/classes/{self.course.pk}/", {"time": "22:00"}, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("end_time", invalid.data)
        self.course.refresh_from_db()
        self.assertEqual(str(self.course.time), "20:45:00")

    def test_end_only_edit_can_cross_21_00_and_clear_the_end(self):
        later = self.client.patch(f"/api/classes/{self.course.pk}/", {"end_time": "21:45"}, format="json")
        self.assertEqual(later.status_code, 200, later.data)
        self.assertEqual(later.data["end_time"], "21:45:00")

        invalid = self.client.patch(f"/api/classes/{self.course.pk}/", {"end_time": "20:30"}, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("end_time", invalid.data)

        cleared = self.client.patch(f"/api/classes/{self.course.pk}/", {"end_time": None}, format="json")
        self.assertEqual(cleared.status_code, 200, cleared.data)
        self.assertIsNone(cleared.data["end_time"])
        self.course.refresh_from_db()
        self.assertIsNone(self.course.end_time)


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class ClassScheduleQueryReviewTests(APITestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(username="office")
        user.groups.add(Group.objects.get_or_create(name="Office")[0])
        self.client.force_authenticate(user)
        self.teachers = []
        for index in range(3):
            self.teachers.append(Teacher.objects.create(
                name=f"Teacher {index}", email=f"teacher{index}@example.com",
                phone=f"077000009{index}", subject="Maths",
            ))
        for index in range(12):
            Class.objects.create(
                class_name=f"Boundary Class {index}", grade="Grade 10",
                day_of_week="Monday" if index % 2 == 0 else "Tuesday",
                time=f"{6 + index // 6:02d}:{(index % 6) * 10:02d}",
                monthly_fee="2000.00", teacher=self.teachers[index % 3],
            )

    def test_schedule_queries_load_teacher_labels_without_per_class_lookups(self):
        with self.assertNumQueries(5):
            week = self.client.get("/api/classes/")
        with self.assertNumQueries(5):
            day = self.client.get("/api/classes/?day=Monday")

        self.assertEqual(week.status_code, 200)
        self.assertEqual(day.status_code, 200)
        self.assertEqual(len(week.data), 12)
        self.assertEqual(len(day.data), 6)
        self.assertEqual({row["teacher_name"] for row in week.data}, {teacher.name for teacher in self.teachers})
        for row in week.data:
            self.assertIsNotNone(row["teacher_joined_date"])
        for row in day.data:
            self.assertEqual(row["day_of_week"], "Monday")
            self.assertIn(row["teacher_name"], {teacher.name for teacher in self.teachers})

    def test_class_directory_opt_in_pagination_and_validation(self):
        first = self.client.get("/api/classes/?page=1&page_size=5")
        last = self.client.get("/api/classes/?page=3&page_size=5")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(last.status_code, 200)
        self.assertEqual(first.data["count"], 12)
        self.assertEqual(len(first.data["results"]), 5)
        self.assertEqual(len(last.data["results"]), 2)
        self.assertIsNotNone(first.data["next"])
        self.assertIsNone(last.data["next"])
        self.assertEqual({row["class_name"] for row in first.data["results"]} | {row["class_name"] for row in last.data["results"]} |
                         {row["class_name"] for row in self.client.get("/api/classes/?page=2&page_size=5").data["results"]},
                         {row["class_name"] for row in self.client.get("/api/classes/").data})

        bad_page = self.client.get("/api/classes/?page=0")
        self.assertEqual(bad_page.status_code, 400)
        self.assertIn("page", bad_page.data)
        bad_size = self.client.get("/api/classes/?page_size=101")
        self.assertEqual(bad_size.status_code, 400)
        self.assertIn("page_size", bad_size.data)

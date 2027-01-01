from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import IntegrityError, transaction
from django.test import override_settings
from rest_framework.request import Request
from rest_framework.test import APIClient, APIRequestFactory, APITestCase

from tuition.models import Class, FeeRecord, Student, Teacher
from tuition.models.account import TeacherAccount
from tuition.models.audit import AuditEvent
from tuition.pagination import list_response
from tuition.selectors.students import history_for, student_queryset
from tuition.serializers import FeeRecordSerializer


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

    def test_unpaged_list_preserves_array_response_with_search_and_grade_filters(self):
        created = self.create_student(student_id="ST07", full_name="Test Student", grade="Grade 10")
        self.create_student(student_id="ST08", full_name="Other Student", grade="Grade 11")

        response = self.client.get("/api/students/", {"grade": "Grade 10", "search": "ST07"})
        self.assertEqual(response.status_code, 200)
        self.assertIsInstance(response.data, list)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["id"], created.data["id"])
        self.assertEqual(response.data[0]["student_id"], "ST07")

    def test_opt_in_pagination_splits_55_students_into_20_20_15_without_duplicates(self):
        students = [
            Student(
                student_id=f"ST{index:03d}",
                full_name="Same Name" if index <= 10 else f"Student {index:03d}",
                grade="Grade 10",
                parent_phone=f"077000{index:04d}",
            )
            for index in range(1, 56)
        ]
        Student.objects.bulk_create(students)

        seen_ids = []
        expected_lengths = {1: 20, 2: 20, 3: 15}
        for page_num, expected_len in expected_lengths.items():
            response = self.client.get("/api/students/", {"page": page_num, "page_size": 20})
            self.assertEqual(response.status_code, 200, response.data)
            self.assertEqual(response.data["count"], 55)
            self.assertEqual(len(response.data["results"]), expected_len)
            if page_num == 1:
                self.assertIsNone(response.data["previous"])
                self.assertIsNotNone(response.data["next"])
            elif page_num == 3:
                self.assertIsNotNone(response.data["previous"])
                self.assertIsNone(response.data["next"])
            seen_ids.extend(row["id"] for row in response.data["results"])

        self.assertEqual(len(seen_ids), 55)
        self.assertEqual(len(set(seen_ids)), 55)

        exhausted = self.client.get("/api/students/", {"page": 4, "page_size": 20})
        self.assertEqual(exhausted.status_code, 404)

    def test_empty_page_1_succeeds_and_invalid_page_params_return_400(self):
        empty = self.client.get("/api/students/", {"search": "NoSuchStudent", "page": 1, "page_size": 20})
        self.assertEqual(empty.status_code, 200)
        self.assertEqual(empty.data, {"count": 0, "next": None, "previous": None, "results": []})

        invalid_cases = [
            ({"page": "0"}, "page"),
            ({"page": "-1"}, "page"),
            ({"page": "abc"}, "page"),
            ({"page": ""}, "page"),
            ({"page": "1234567890"}, "page"),
            ({"page_size": "0"}, "page_size"),
            ({"page_size": "abc"}, "page_size"),
            ({"page_size": "101"}, "page_size"),
        ]
        for params, field in invalid_cases:
            with self.subTest(params=params):
                response = self.client.get("/api/students/", params)
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.data)

    def test_list_response_include_total_covers_full_filtered_queryset(self):
        student = Student.objects.create(
            student_id="ST99",
            full_name="Fee Student",
            grade="Grade 10",
            parent_phone="0770000099",
        )
        student.classes.add(self.g10_maths)
        fees = []
        for idx in range(55):
            year = 2020 + (idx // 12)
            month = (idx % 12) + 1
            fees.append(
                FeeRecord(
                    student=student,
                    tuition_class=self.g10_maths,
                    month=month,
                    year=year,
                    amount=Decimal("100.00"),
                )
            )
        FeeRecord.objects.bulk_create(fees)
        queryset = FeeRecord.objects.select_related("student", "tuition_class").order_by("pk")

        factory = APIRequestFactory()

        class DummyView:
            def __init__(self, req):
                self.request = req

            def get_serializer(self, instance, many=False):
                return FeeRecordSerializer(instance, many=many)

        for page_num, expected_len in [(1, 20), (2, 20), (3, 15)]:
            req = Request(factory.get("/api/fees/", {"page": page_num, "page_size": 20}))
            response = list_response(DummyView(req), queryset, include_total=True)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data["count"], 55)
            self.assertEqual(len(response.data["results"]), expected_len)
            self.assertEqual(response.data["total_amount"], "5500.00")

    def test_teacher_and_unassigned_accounts_are_denied_student_access(self):
        created = self.create_student(student_id="ST07", classes=[self.g10_maths.pk])
        student_pk = created.data["id"]

        users = get_user_model().objects
        teacher_user = users.create_user(username="linked_teacher")
        TeacherAccount.objects.create(user=teacher_user, teacher=self.teacher)
        unassigned_user = users.create_user(username="no_role_user")

        self.assertEqual(student_queryset(teacher_user).count(), 0)
        self.assertEqual(student_queryset(unassigned_user).count(), 0)

        for user in (teacher_user, unassigned_user):
            client = APIClient()
            client.force_authenticate(user)
            with self.subTest(username=user.username):
                self.assertEqual(client.get("/api/students/").status_code, 403)
                self.assertEqual(client.get("/api/students/", {"page": 1, "page_size": 20}).status_code, 403)
                self.assertEqual(client.get(f"/api/students/{student_pk}/").status_code, 403)
                self.assertEqual(client.get(f"/api/students/{student_pk}/fees/").status_code, 403)
                self.assertEqual(
                    client.patch(f"/api/students/{student_pk}/", {"full_name": "Blocked"}, format="json").status_code,
                    403,
                )
                self.assertEqual(client.delete(f"/api/students/{student_pk}/").status_code, 403)

        admin_user = users.create_user(username="admin_students", is_staff=True)
        admin_user.groups.add(Group.objects.get_or_create(name="Administrators")[0])
        admin_client = APIClient()
        admin_client.force_authenticate(admin_user)
        self.assertEqual(admin_client.get("/api/students/", {"page": 1, "page_size": 20}).status_code, 200)

    def test_fee_history_preserves_former_enrollments_sorted_newest_first_and_blocks_new_charge(self):
        created = self.create_student(student_id="ST07", classes=[self.g10_maths.pk, self.g10_science.pk])
        student_pk = created.data["id"]

        older_fee = self.client.post(
            "/api/fees/",
            {
                "student": student_pk,
                "tuition_class": self.g10_science.pk,
                "month": 11,
                "year": 2026,
                "amount": "3200.00",
                "status": "Unpaid",
            },
            format="json",
        )
        self.assertEqual(older_fee.status_code, 201, older_fee.data)

        paid_fee = self.client.post(
            "/api/fees/",
            {
                "student": student_pk,
                "tuition_class": self.g10_maths.pk,
                "month": 12,
                "year": 2026,
                "amount": "3000.00",
                "status": "Paid",
                "paid_date": "2026-12-21",
            },
            format="json",
        )
        self.assertEqual(paid_fee.status_code, 201, paid_fee.data)

        # Remove all enrollments.
        unenroll = self.client.patch(f"/api/students/{student_pk}/", {"classes": []}, format="json")
        self.assertEqual(unenroll.status_code, 200, unenroll.data)
        self.assertEqual(unenroll.data["classes"], [])

        # History keeps both charges, unpaged, newest billing period first.
        history = self.client.get(f"/api/students/{student_pk}/fees/")
        self.assertEqual(history.status_code, 200, history.data)
        self.assertIsInstance(history.data, list)
        self.assertEqual([row["id"] for row in history.data], [paid_fee.data["id"], older_fee.data["id"]])
        self.assertEqual(history.data[0]["student"], student_pk)
        self.assertEqual(history.data[0]["tuition_class"], self.g10_maths.pk)
        self.assertEqual(history.data[0]["month"], 12)
        self.assertEqual(history.data[0]["year"], 2026)
        self.assertEqual(history.data[0]["amount"], "3000.00")
        self.assertEqual(history.data[0]["status"], "Paid")
        self.assertEqual(history.data[0]["paid_date"], "2026-12-21")
        self.assertEqual(history.data[0]["class_name"], "Maths 10")
        self.assertEqual(history.data[0]["student_code"], "ST07")

        # Selector stays efficient with select_related (1 query for all rows).
        student_obj = Student.objects.get(pk=student_pk)
        with self.assertNumQueries(1):
            rows = list(history_for(student_obj))
            labels = [(row.student.student_id, row.tuition_class.class_name) for row in rows]
        self.assertEqual(labels, [("ST07", "Maths 10"), ("ST07", "Science 10")])

        # Creating a new charge for the former class is blocked.
        blocked_new_fee = self.client.post(
            "/api/fees/",
            {
                "student": student_pk,
                "tuition_class": self.g10_maths.pk,
                "month": 1,
                "year": 2027,
                "amount": "3000.00",
            },
            format="json",
        )
        self.assertEqual(blocked_new_fee.status_code, 400)
        self.assertIn("tuition_class", blocked_new_fee.data)

    def test_unlinked_student_delete_records_single_audit_event_and_linked_student_returns_409(self):
        unlinked = self.create_student(student_id="ST50", full_name="Unlinked Student")
        unlinked_pk = unlinked.data["id"]

        deleted = self.client.delete(f"/api/students/{unlinked_pk}/")
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(Student.objects.filter(pk=unlinked_pk).exists())
        events = list(
            AuditEvent.objects.filter(action="record.deleted", entity="Student", entity_id=str(unlinked_pk))
        )
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0].actor.username, "office_students")

        linked = self.create_student(student_id="ST51", full_name="Linked Student", classes=[self.g10_maths.pk])
        linked_pk = linked.data["id"]
        fee = self.client.post(
            "/api/fees/",
            {
                "student": linked_pk,
                "tuition_class": self.g10_maths.pk,
                "month": 12,
                "year": 2026,
                "amount": "3000.00",
            },
            format="json",
        )
        self.assertEqual(fee.status_code, 201, fee.data)

        blocked = self.client.delete(f"/api/students/{linked_pk}/")
        self.assertEqual(blocked.status_code, 409)
        self.assertEqual(
            blocked.data["detail"],
            "This student has saved fee records. Keep the student to preserve their payment history.",
        )
        self.assertTrue(Student.objects.filter(pk=linked_pk).exists())
        self.assertFalse(
            AuditEvent.objects.filter(action="record.deleted", entity="Student", entity_id=str(linked_pk)).exists()
        )

    def test_audit_failure_rolls_back_student_deletion(self):
        created = self.create_student(student_id="ST52", full_name="Rollback Student")
        student_pk = created.data["id"]

        with patch("tuition.views.base.record_event", side_effect=RuntimeError("audit offline")):
            with self.assertRaises(RuntimeError):
                self.client.delete(f"/api/students/{student_pk}/")

        self.assertTrue(Student.objects.filter(pk=student_pk).exists())

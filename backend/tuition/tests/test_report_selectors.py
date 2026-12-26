from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser, Group
from django.test import TestCase

from tuition.models import Class, FeeRecord, Student, Teacher
from tuition.models.account import TeacherAccount
from tuition.selectors.reports import get_statement_for_user, get_statements_for_user
from tuition.services.payouts import freeze, record_adjustment


class StatementSelectorTests(TestCase):
    def setUp(self):
        User = get_user_model()
        admin_group = Group.objects.create(name="Administrators")
        office_group = Group.objects.create(name="Office")

        self.admin = User.objects.create_user(username="sel_admin", is_staff=True)
        self.admin.groups.add(admin_group)
        self.office = User.objects.create_user(username="sel_office")
        self.office.groups.add(office_group)
        self.unassigned = User.objects.create_user(username="sel_unassigned")

        self.teacher_a = Teacher.objects.create(
            name="Alice Teacher", subject="Maths", phone="0770000001", email="sel-alice@example.com",
        )
        self.teacher_b = Teacher.objects.create(
            name="Bob Teacher", subject="Science", phone="0770000002", email="sel-bob@example.com",
        )
        self.teacher_a_user = User.objects.create_user(username="sel_teacher_a")
        self.teacher_b_user = User.objects.create_user(username="sel_teacher_b")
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
            student_id="SEL01", full_name="Selector Student", grade="Grade 10", parent_phone="0771111111",
        )
        student.classes.add(self.class_a, self.class_b)
        FeeRecord.objects.create(
            student=student, tuition_class=self.class_a, month=12, year=2026,
            amount=Decimal("3000.00"), status=FeeRecord.Status.PAID,
        )
        FeeRecord.objects.create(
            student=student, tuition_class=self.class_b, month=12, year=2026,
            amount=Decimal("4000.00"), status=FeeRecord.Status.PAID,
        )

        self.stmt_a, _ = freeze(actor=self.admin, teacher_id=self.teacher_a.pk, month=12, year=2026)
        self.stmt_b, _ = freeze(actor=self.admin, teacher_id=self.teacher_b.pk, month=12, year=2026)
        record_adjustment(
            statement_id=self.stmt_a.pk,
            actor=self.admin,
            amount="-50.00",
            reason="Initial correction",
            request_key="sel-adj-1",
        )

    def test_admin_lists_all_statements_and_filters_by_period_or_teacher(self):
        all_rows = list(get_statements_for_user(self.admin))
        self.assertEqual({row.pk for row in all_rows}, {self.stmt_a.pk, self.stmt_b.pk})

        filtered = list(get_statements_for_user(self.admin, month=12, year=2026, teacher_id=self.teacher_a.pk))
        self.assertEqual([row.pk for row in filtered], [self.stmt_a.pk])

        empty = list(get_statements_for_user(self.admin, month=11, year=2026))
        self.assertEqual(empty, [])

    def test_teacher_scoping_uses_captured_teacher_id_after_class_reassignment(self):
        # Reassign Alice's class to Bob after finalization; visibility must NOT transfer.
        self.class_a.teacher = self.teacher_b
        self.class_a.save(update_fields=("teacher",))

        alice_rows = list(get_statements_for_user(self.teacher_a_user))
        bob_rows = list(get_statements_for_user(self.teacher_b_user))
        self.assertEqual([row.pk for row in alice_rows], [self.stmt_a.pk])
        self.assertEqual([row.pk for row in bob_rows], [self.stmt_b.pk])

        # Explicit request for another teacher returns empty queryset.
        self.assertEqual(
            list(get_statements_for_user(self.teacher_a_user, teacher_id=self.teacher_b.pk)),
            [],
        )
        self.assertIsNone(get_statement_for_user(self.stmt_a.pk, self.teacher_b_user))
        self.assertEqual(get_statement_for_user(self.stmt_a.pk, self.teacher_a_user).pk, self.stmt_a.pk)

    def test_office_unassigned_and_anonymous_have_no_visibility(self):
        for user in (self.office, self.unassigned, AnonymousUser()):
            with self.subTest(user=user):
                self.assertEqual(list(get_statements_for_user(user)), [])
                self.assertIsNone(get_statement_for_user(self.stmt_a.pk, user))

    def test_single_statement_loads_adjustments_and_related_users_without_n_plus_one(self):
        record_adjustment(
            statement_id=self.stmt_a.pk,
            actor=self.admin,
            amount="25.00",
            reason="Follow-up correction",
            request_key="sel-adj-2",
        )
        statement = get_statement_for_user(self.stmt_a.pk, self.admin)
        self.assertIsNotNone(statement)
        with self.assertNumQueries(0):
            self.assertEqual(statement.teacher.name, "Alice Teacher")
            self.assertEqual(statement.finalized_by.username, "sel_admin")
            adjustments = list(statement.adjustments.all())
            self.assertEqual(len(adjustments), 2)
            self.assertEqual(
                [adj.requester.username for adj in adjustments],
                ["sel_admin", "sel_admin"],
            )

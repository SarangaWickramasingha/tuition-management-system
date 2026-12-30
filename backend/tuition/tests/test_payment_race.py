"""Exercise real transaction boundaries with two independent PostgreSQL clients."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from threading import Barrier
from unittest import skipUnless

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import close_old_connections, connection, connections
from django.test import TransactionTestCase
from rest_framework.exceptions import ValidationError

from tuition.models import Class, FeeRecord, Student, Teacher
from tuition.models.audit import AuditEvent
from tuition.services.payments import PaymentConflict, confirm_payment, create_charge


@skipUnless(connection.vendor == "postgresql", "Payment races require PostgreSQL row locking")
class PaymentRaceTests(TransactionTestCase):
    def setUp(self):
        office, _ = Group.objects.get_or_create(name="Office")
        self.actors = []
        for name in ("first-office", "second-office"):
            actor = get_user_model().objects.create_user(username=name)
            actor.groups.add(office)
            self.actors.append(actor.pk)
        teacher = Teacher.objects.create(
            name="Test Teacher", subject="Maths", email="race@example.test", phone="0770000001",
        )
        course = Class.objects.create(
            teacher=teacher, class_name="Maths", grade="Grade 10",
            day_of_week="Monday", time="15:00", monthly_fee=Decimal("3000.00"),
        )
        student = Student.objects.create(
            student_id="RACE01", full_name="Test Student", grade=course.grade, parent_phone="0770000002",
        )
        student.classes.add(course)
        self.charge = {
            "student": student, "tuition_class": course, "month": 12, "year": 2026,
            "amount": course.monthly_fee,
        }

    def race(self, attempt):
        gate = Barrier(2, timeout=10)

        def worker(actor_id):
            close_old_connections()
            try:
                actor = get_user_model().objects.get(pk=actor_id)
                with connection.cursor() as cursor:
                    cursor.execute("SELECT pg_backend_pid()")
                    pid = cursor.fetchone()[0]
                gate.wait()
                return pid, attempt(actor)
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.map(worker, self.actors)
        self.assertNotEqual(first[0], second[0])
        return [first[1], second[1]]

    def test_simultaneous_duplicate_charges_create_one_row_and_event(self):
        def attempt(actor):
            try:
                create_charge(self.charge, actor=actor)
            except ValidationError as error:
                self.assertIn("already exists", str(error.detail["non_field_errors"]))
                return 400
            return 201

        statuses = self.race(attempt)
        self.assertCountEqual(statuses, [201, 400])
        fee = FeeRecord.objects.get()
        event = AuditEvent.objects.get(action="fee.created", entity_id=str(fee.pk))
        self.assertEqual(event.actor_id, self.actors[statuses.index(201)])

    def confirm_together(self, dates):
        fee = FeeRecord.objects.create(**self.charge)
        requested = dict(zip(self.actors, dates))

        def attempt(actor):
            try:
                confirm_payment(actor=actor, fee_id=fee.pk, paid_date=requested[actor.pk], clock=date.today)
            except PaymentConflict:
                return 409
            return 200

        statuses = self.race(attempt)
        fee.refresh_from_db()
        event = AuditEvent.objects.get(action="fee.paid", entity_id=str(fee.pk))
        self.assertEqual(fee.status, FeeRecord.Status.PAID)
        self.assertEqual(fee.paid_date, requested[event.actor_id])
        self.assertEqual(event.changes["paid_date"], fee.paid_date.isoformat())
        return statuses, event.actor_id

    def test_conflicting_dates_preserve_the_winning_payment_and_actor(self):
        statuses, winner = self.confirm_together([date(2026, 12, 21), date(2026, 12, 22)])
        self.assertCountEqual(statuses, [200, 409])
        self.assertEqual(winner, self.actors[statuses.index(200)])

    def test_simultaneous_same_date_retries_share_one_audit_event(self):
        statuses, _ = self.confirm_together([date(2026, 12, 21)] * 2)
        self.assertEqual(statuses, [200, 200])

from datetime import date
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser, Group
from django.db import transaction
from django.test import override_settings
from rest_framework.test import APITestCase

from tuition.models import SystemSettings, Teacher
from tuition.models.account import TeacherAccount
from tuition.models.audit import AuditEvent
from tuition.services.audit import record_event


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class AuditApiTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.admin_group = Group.objects.create(name="Administrators")
        self.office_group = Group.objects.create(name="Office")

        self.admin = User.objects.create_user(username="audit_admin", is_staff=True)
        self.admin.groups.add(self.admin_group)

        self.other_admin = User.objects.create_user(username="other_admin", is_staff=True)
        self.other_admin.groups.add(self.admin_group)

        self.office = User.objects.create_user(username="office_user")
        self.office.groups.add(self.office_group)

        self.teacher_user = User.objects.create_user(username="teacher_user")
        self.teacher = Teacher.objects.create(
            name="Test Teacher", subject="Maths", phone="0770000001", email="audit-teacher@example.com",
        )
        TeacherAccount.objects.create(user=self.teacher_user, teacher=self.teacher)

        self.unassigned = User.objects.create_user(username="unassigned_user")
        self.staff_only = User.objects.create_user(username="staff_only", is_staff=True)
        self.non_staff_admin = User.objects.create_user(username="non_staff_admin", is_staff=False)
        self.non_staff_admin.groups.add(self.admin_group)
        self.non_staff_superuser = User.objects.create_user(
            username="non_staff_su", is_superuser=True, is_staff=False,
        )
        self.staff_superuser = User.objects.create_superuser(
            username="staff_su", email="staffsu@example.com", password="test-only-password", is_staff=True,
        )
        self.conflicting = User.objects.create_user(username="conflicting_admin", is_staff=True)
        self.conflicting.groups.add(self.admin_group, self.office_group)

    def create_sample_events(self):
        first = record_event(
            actor=self.admin,
            action="payment_recorded",
            entity="FeeRecord",
            entity_id=10,
            changes={
                "status": "Paid",
                "paid_date": date(2026, 12, 23),
                "amount": Decimal("3000.00"),
                "month": 12,
                "year": 2026,
                "password": "should-not-be-stored",
                "parent_phone": "0779999999",
            },
        )
        second = record_event(
            actor=self.other_admin,
            action="commission_updated",
            entity="SystemSettings",
            entity_id=1,
            changes={
                "commission_percentage": Decimal("7.50"),
                "previous_rate": Decimal("5.00"),
                "currency": "LKR",
                "credentials": "secret",
            },
        )
        third = record_event(
            actor=self.admin,
            action="commission_updated",
            entity="SystemSettings",
            entity_id=1,
            changes={"commission_percentage": Decimal("8.00"), "previous_rate": Decimal("7.50")},
        )
        return first, second, third

    def test_permissions_enforced(self):
        response = self.client.get("/api/audit/")
        self.assertEqual(response.status_code, 403)

        denied_users = (
            self.office,
            self.teacher_user,
            self.unassigned,
            self.staff_only,
            self.non_staff_admin,
            self.non_staff_superuser,
            self.conflicting,
        )
        for user in denied_users:
            with self.subTest(user=user.username):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get("/api/audit/").status_code, 403)

        for user in (self.admin, self.staff_superuser):
            with self.subTest(allowed=user.username):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get("/api/audit/").status_code, 200)

    def test_list_returns_expected_fields_newest_first_and_filters_changes(self):
        first, second, third = self.create_sample_events()
        self.client.force_authenticate(self.admin)

        response = self.client.get("/api/audit/")
        self.assertEqual(response.status_code, 200)
        rows = response.data
        self.assertEqual([row["id"] for row in rows], [third.pk, second.pk, first.pk])
        self.assertEqual(
            set(rows[0].keys()),
            {"id", "actor", "action", "entity", "entity_id", "changes", "created_at"},
        )
        self.assertEqual(rows[0]["actor"], "audit_admin")
        self.assertEqual(rows[2]["actor"], "audit_admin")
        self.assertEqual(
            rows[2]["changes"],
            {
                "status": "Paid",
                "paid_date": "2026-12-23",
                "amount": "3000.00",
                "month": "12",
                "year": "2026",
            },
        )
        self.assertNotIn("password", rows[2]["changes"])
        self.assertNotIn("parent_phone", rows[2]["changes"])
        self.assertNotIn("credentials", rows[1]["changes"])

    def test_filter_by_action_and_actor_id(self):
        first, second, third = self.create_sample_events()
        self.client.force_authenticate(self.admin)

        by_action = self.client.get("/api/audit/", {"action": "commission_updated"})
        self.assertEqual(by_action.status_code, 200)
        self.assertEqual([row["id"] for row in by_action.data], [third.pk, second.pk])

        by_actor = self.client.get("/api/audit/", {"actor": str(self.other_admin.pk)})
        self.assertEqual(by_actor.status_code, 200)
        self.assertEqual([row["id"] for row in by_actor.data], [second.pk])

        combined = self.client.get(
            "/api/audit/", {"action": "commission_updated", "actor": str(self.admin.pk)},
        )
        self.assertEqual(combined.status_code, 200)
        self.assertEqual([row["id"] for row in combined.data], [third.pk])

        missing = self.client.get("/api/audit/", {"actor": "999999"})
        self.assertEqual(missing.status_code, 200)
        self.assertEqual(missing.data, [])

        invalid = self.client.get("/api/audit/", {"actor": "not-an-id"})
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("actor", invalid.data)

    def test_deleted_actor_preserves_event_with_null_username(self):
        event = record_event(
            actor=self.other_admin,
            action="payment_recorded",
            entity="FeeRecord",
            entity_id=99,
            changes={"status": "Paid"},
        )
        self.other_admin.delete()
        self.client.force_authenticate(self.admin)

        response = self.client.get("/api/audit/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data[0]["id"], event.pk)
        self.assertIsNone(response.data[0]["actor"])

    def test_record_event_rolls_back_with_caller_transaction(self):
        with self.assertRaises(RuntimeError):
            with transaction.atomic():
                record_event(
                    actor=self.admin,
                    action="payment_recorded",
                    entity="FeeRecord",
                    entity_id=55,
                    changes={"status": "Paid"},
                )
                raise RuntimeError("boom")
        self.assertFalse(AuditEvent.objects.filter(entity_id="55").exists())

    def test_write_methods_are_not_allowed(self):
        self.client.force_authenticate(self.admin)
        for method in ("post", "put", "patch", "delete"):
            with self.subTest(method=method):
                response = getattr(self.client, method)("/api/audit/", {}, format="json")
                self.assertEqual(response.status_code, 405)

    def test_record_event_allows_none_and_anonymous_actors(self):
        none_event = record_event(
            actor=None,
            action="payment_recorded",
            entity="FeeRecord",
            entity_id=101,
            changes={"status": "Paid"},
        )
        anon_event = record_event(
            actor=AnonymousUser(),
            action="settings_updated",
            entity="SystemSettings",
            entity_id=1,
            changes={"currency": "LKR"},
        )
        self.assertIsNone(none_event.actor)
        self.assertIsNone(anon_event.actor)

        self.client.force_authenticate(self.admin)
        response = self.client.get("/api/audit/")
        self.assertEqual(response.status_code, 200)
        by_id = {row["id"]: row for row in response.data}
        self.assertIsNone(by_id[none_event.pk]["actor"])
        self.assertIsNone(by_id[anon_event.pk]["actor"])

    def test_record_event_handles_none_and_empty_changes(self):
        none_changes = record_event(
            actor=self.admin,
            action="settings_updated",
            entity="SystemSettings",
            entity_id=1,
            changes=None,
        )
        empty_changes = record_event(
            actor=self.admin,
            action="settings_updated",
            entity="SystemSettings",
            entity_id=1,
            changes={},
        )
        none_changes.refresh_from_db()
        empty_changes.refresh_from_db()
        self.assertEqual(none_changes.changes, {})
        self.assertEqual(empty_changes.changes, {})

    def test_record_event_keeps_only_all_nine_allowed_keys_as_strings(self):
        raw_changes = {
            "status": "Paid",
            "paid_date": date(2026, 12, 23),
            "amount": Decimal("4500.50"),
            "commission_percentage": Decimal("7.25"),
            "previous_rate": Decimal("5.00"),
            "month": 12,
            "year": 2026,
            "teacher_id": 14,
            "currency": "LKR",
            "full_name": "Jane Student",
            "address": "42 Lake Road",
            "credentials": "admin:secret",
            "password": "super-secret-password",
            "parent_phone": "0771234567",
            "email": "jane@example.com",
            "token": "csrf-or-session-token",
        }
        event = record_event(
            actor=self.admin,
            action="payment_recorded",
            entity="FeeRecord",
            entity_id=123,
            changes=raw_changes,
        )
        event.refresh_from_db()
        self.assertEqual(event.entity_id, "123")
        self.assertEqual(
            event.changes,
            {
                "status": "Paid",
                "paid_date": "2026-12-23",
                "amount": "4500.50",
                "commission_percentage": "7.25",
                "previous_rate": "5.00",
                "month": "12",
                "year": "2026",
                "teacher_id": "14",
                "currency": "LKR",
            },
        )
        self.assertTrue(all(isinstance(value, str) for value in event.changes.values()))

    def test_inactive_staff_admin_and_superuser_are_denied(self):
        User = get_user_model()
        inactive_admin = User.objects.create_user(
            username="inactive_admin", is_staff=True, is_active=False,
        )
        inactive_admin.groups.add(self.admin_group)
        inactive_superuser = User.objects.create_superuser(
            username="inactive_su",
            email="inactive-su@example.com",
            password="test-only-password",
            is_staff=True,
            is_active=False,
        )
        for user in (inactive_admin, inactive_superuser):
            with self.subTest(user=user.username):
                self.client.force_authenticate(user)
                self.assertEqual(self.client.get("/api/audit/").status_code, 403)


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class SettingsAuditIntegrationTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.admin_group = Group.objects.create(name="Administrators")
        self.admin = User.objects.create_user(username="settings_admin", is_staff=True)
        self.admin.groups.add(self.admin_group)
        self.client.force_authenticate(self.admin)
        self.settings = SystemSettings.get_solo()

    def test_commission_update_records_single_audit_event_and_excludes_sensitive_fields(self):
        response = self.client.patch(
            "/api/settings/",
            {
                "commission_percentage": "8.50",
                "institute_name": "Updated Institute",
                "phone": "0119998888",
                "address": "123 Secret Lane",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(AuditEvent.objects.count(), 1)
        event = AuditEvent.objects.get()
        self.assertEqual(event.actor, self.admin)
        self.assertEqual(event.action, "commission_updated")
        self.assertEqual(event.entity, "SystemSettings")
        self.assertEqual(event.entity_id, "1")
        self.assertEqual(
            event.changes,
            {"commission_percentage": "8.50", "previous_rate": "5.00"},
        )
        for excluded in ("institute_name", "phone", "address"):
            self.assertNotIn(excluded, event.changes)

    def test_unchanged_commission_and_non_audited_fields_create_no_event(self):
        same = self.client.patch(
            "/api/settings/",
            {"commission_percentage": "5.00", "currency": "LKR"},
            format="json",
        )
        self.assertEqual(same.status_code, 200, same.data)

        metadata_only = self.client.patch(
            "/api/settings/",
            {
                "institute_name": "Renamed Institute",
                "phone": "0112223333",
                "address": "45 Main Street",
            },
            format="json",
        )
        self.assertEqual(metadata_only.status_code, 200, metadata_only.data)
        self.assertEqual(AuditEvent.objects.count(), 0)

    def test_currency_update_records_settings_updated_event(self):
        response = self.client.patch("/api/settings/", {"currency": "USD"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(AuditEvent.objects.count(), 1)
        event = AuditEvent.objects.get()
        self.assertEqual(event.action, "settings_updated")
        self.assertEqual(event.entity, "SystemSettings")
        self.assertEqual(event.entity_id, "1")
        self.assertEqual(event.changes, {"currency": "USD"})

    def test_commission_and_currency_change_together_logs_both_in_one_event(self):
        response = self.client.patch(
            "/api/settings/",
            {"commission_percentage": "6.75", "currency": "USD"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(AuditEvent.objects.count(), 1)
        event = AuditEvent.objects.get()
        self.assertEqual(event.action, "commission_updated")
        self.assertEqual(
            event.changes,
            {
                "commission_percentage": "6.75",
                "previous_rate": "5.00",
                "currency": "USD",
            },
        )

    def test_audit_failure_rolls_back_settings_update(self):
        with patch("tuition.views.settings.record_event", side_effect=RuntimeError("audit down")):
            with self.assertRaises(RuntimeError):
                self.client.patch(
                    "/api/settings/",
                    {"commission_percentage": "9.25", "currency": "USD"},
                    format="json",
                )
        self.settings.refresh_from_db()
        self.assertEqual(self.settings.commission_percentage, Decimal("5.00"))
        self.assertEqual(self.settings.currency, "LKR")
        self.assertEqual(AuditEvent.objects.count(), 0)

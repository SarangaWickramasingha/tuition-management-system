import logging
import os
import runpy
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser, Group
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models.deletion import ProtectedError
from django.test import Client, SimpleTestCase, TestCase, override_settings
from django.urls import resolve, reverse
from rest_framework.test import APITestCase

from tuition.models import Class, Student, Teacher
from tuition.models.account import TeacherAccount
from tuition.models.audit import AuditEvent
from tuition.permissions import access_for, allows


def _request_id_fixture(get_response):
    """Exercise the reporting middleware contract before the shared module lands."""
    def handle(request):
        request.request_id = "test-request-id"
        response = get_response(request)
        response["X-Request-ID"] = request.request_id
        return response

    return handle


class CacheSettingsTests(SimpleTestCase):
    def test_windows_development_cache_does_not_override_shared_backends(self):
        for platform, debug, redis, backend in (
            ("win32", "true", "", "django.core.cache.backends.locmem.LocMemCache"),
            ("win32", "false", "", "django.core.cache.backends.filebased.FileBasedCache"),
            ("linux", "true", "", "django.core.cache.backends.filebased.FileBasedCache"),
            ("win32", "true", "redis://localhost:6379/0", "django_redis.cache.RedisCache"),
        ):
            with self.subTest(platform=platform, debug=debug, redis=bool(redis)), \
                    patch("sys.platform", platform), patch.dict(os.environ, DJANGO_DEBUG=debug, REDIS_URL=redis):
                config = runpy.run_path(str(settings.BASE_DIR / "config" / "settings.py"))
                self.assertEqual(config["CACHES"]["default"]["BACKEND"], backend)


class AccessTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="member")
        self.office = Group.objects.create(name="Office")
        self.admin = Group.objects.create(name="Administrators")
        self.teacher = Teacher.objects.create(name="Test Teacher", email="teacher@example.com")

    def assert_no_access(self, user):
        self.assertEqual(access_for(user), {"permissions": [], "teacher_id": None})
        self.assertFalse(allows(user, "classes.read"))

    def test_anonymous_unassigned_staff_only_and_non_staff_admin(self):
        self.assert_no_access(AnonymousUser())
        self.assert_no_access(self.user)
        self.user.is_staff = True
        self.assert_no_access(self.user)
        self.user.is_staff = False
        self.user.groups.add(self.admin)
        self.assert_no_access(self.user)

    def test_administrator_and_active_superuser(self):
        expected = {
            "permissions": [
                "office", "classes.read", "settings", "reports.all", "audit.read", "statements.finalize",
            ],
            "teacher_id": None,
        }
        self.user.is_staff = True
        self.user.groups.add(self.admin)
        self.assertEqual(access_for(self.user), expected)
        self.user.groups.clear()
        self.user.is_superuser = True
        self.assertEqual(access_for(self.user), expected)
        self.user.is_active = False
        self.assert_no_access(self.user)

    def test_office_permissions_and_revocation(self):
        self.user.groups.add(self.office)
        self.assertEqual(access_for(self.user), {"permissions": ["office", "classes.read"], "teacher_id": None})
        self.assertTrue(allows(self.user, "office"))
        self.assertFalse(allows(self.user, "reports.all"))
        self.assertFalse(allows(self.user, "unknown"))
        self.user.groups.clear()
        self.assert_no_access(self.user)

    def test_conflicting_assignments_fail_closed(self):
        self.user.is_staff = True
        self.user.groups.add(self.office, self.admin)
        self.assert_no_access(self.user)
        TeacherAccount.objects.create(user=self.user, teacher=self.teacher)
        self.assert_no_access(self.user)
        for group in (self.office, self.admin):
            with self.subTest(role=group.name):
                self.user.groups.set([group])
                self.assert_no_access(self.user)

    def test_teacher_link_is_unique_in_both_directions(self):
        TeacherAccount.objects.create(user=self.user, teacher=self.teacher)
        other_user = get_user_model().objects.create_user(username="other")
        other_teacher = Teacher.objects.create(name="Other Teacher", email="other@example.com")
        with self.assertRaises(IntegrityError), transaction.atomic():
            TeacherAccount.objects.create(user=other_user, teacher=self.teacher)
        with self.assertRaises(IntegrityError), transaction.atomic():
            TeacherAccount.objects.create(user=self.user, teacher=other_teacher)
        with self.assertRaises(ProtectedError):
            self.teacher.delete()
        self.user.delete()
        self.assertFalse(TeacherAccount.objects.exists())
        self.assertTrue(Teacher.objects.filter(pk=self.teacher.pk).exists())


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class SessionTests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.client = Client(enforce_csrf_checks=True)
        self.credentials = {"username": "member", "password": "test-only-password"}
        self.user = get_user_model().objects.create_user(**self.credentials)
        self.token = self.client.get("/api/auth/csrf/").json()["csrfToken"]

    def login(self, **changes):
        return self.client.post(
            "/api/auth/login/", {**self.credentials, **changes},
            content_type="application/json", HTTP_X_CSRFTOKEN=self.token,
        )

    def assert_identity(self, permissions, teacher_id=None):
        response = self.login()
        self.assertEqual(response.status_code, 200)
        data = response.json()
        token = data.pop("csrfToken")
        self.assertTrue(token)
        self.assertEqual(data, {
            "id": self.user.pk, "username": self.user.username,
            "permissions": permissions, "teacher_id": teacher_id,
        })
        restored = self.client.get("/api/auth/me/")
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(restored.json(), data)
        return token

    def test_anonymous_session(self):
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": "Authentication required."})
        self.assertNotIn("permissions", response.json())

    @override_settings(
        MIDDLEWARE=settings.MIDDLEWARE
        if "tuition.observability.request_id_middleware" in settings.MIDDLEWARE
        else [f"{__name__}._request_id_fixture", *settings.MIDDLEWARE]
    )
    @patch("tuition.views.auth.observability")
    def test_rejected_login_event_includes_only_safe_fields(self, logger):
        # The setup client already loaded its middleware during the CSRF request.
        self.client = Client(enforce_csrf_checks=True)
        self.token = self.client.get("/api/auth/csrf/").json()["csrfToken"]
        response = self.login(password="never-log-this")
        self.assertEqual(response.status_code, 401)
        logger.log_event.assert_called_once()
        request, event, status = logger.log_event.call_args.args
        self.assertTrue(request.request_id)
        self.assertEqual(request.request_id, response["X-Request-ID"])
        record = logging.makeLogRecord({
            "request_id": request.request_id, "route_name": request.resolver_match.url_name,
            "event_code": event, "http_status": status,
            "msg": f"never-log-this {self.token}",
        })
        formatter = logging.getLogger("tuition.events").handlers[0].formatter
        self.assertEqual(
            formatter.format(record),
            f"request_id={request.request_id} route=session-login event=auth.login status=401",
        )

    @override_settings(
        CORS_ALLOWED_ORIGINS=["http://localhost:5173"],
        CSRF_TRUSTED_ORIGINS=["http://localhost:5173"],
    )
    @patch("rest_framework.throttling.ScopedRateThrottle.get_rate", return_value="1/minute")
    @patch("tuition.views.auth.observability")
    def test_throttle_exposes_retry_time_without_starting_a_session(self, logger, _rate):
        self.assertEqual(self.login(password="incorrect").status_code, 401)
        response = self.client.post(
            "/api/auth/login/", self.credentials, content_type="application/json",
            HTTP_X_CSRFTOKEN=self.token, HTTP_ORIGIN="http://localhost:5173",
        )
        self.assertEqual(response.status_code, 429)
        self.assertGreater(int(response["Retry-After"]), 0)
        self.assertIn("Retry-After", response["Access-Control-Expose-Headers"])
        self.assertIn("throttled", response.json()["detail"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.assertEqual([call.args[1:] for call in logger.log_event.call_args_list],
                         [("auth.login", 401), ("auth.login", 429)])

    @patch("tuition.views.auth.observability")
    def test_operational_logging_failure_does_not_break_sessions(self, logger):
        logger.log_event.side_effect = RuntimeError("logging unavailable")
        with self.assertLogs("tuition.views.auth", level="WARNING") as logs:
            token = self.assert_identity([])
            response = self.client.post("/api/auth/logout/", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(logger.log_event.call_args.args[1:], ("auth.logout", 200))
        self.assertNotIn(self.credentials["password"], str(logs.output))
        self.assertNotIn(token, str(logs.output))

    def test_login_requires_csrf_and_valid_credentials(self):
        rejected = self.client.post("/api/auth/login/", self.credentials, content_type="application/json")
        self.assertEqual(rejected.status_code, 403)
        wrong = self.login(password="incorrect")
        self.assertEqual(wrong.status_code, 401)
        self.assertEqual(wrong.json(), {"detail": "Incorrect username or password."})
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_office_session_rotates_csrf_and_requires_new_token_for_logout(self):
        self.user.groups.add(Group.objects.create(name="Office"))
        cookie = self.client.cookies["csrftoken"].value
        refreshed = self.assert_identity(["office", "classes.read"])
        self.assertNotEqual(self.client.cookies["csrftoken"].value, cookie)
        stale = self.client.post("/api/auth/logout/", HTTP_X_CSRFTOKEN=self.token)
        self.assertEqual(stale.status_code, 403)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)
        logout = self.client.post("/api/auth/logout/", HTTP_X_CSRFTOKEN=refreshed)
        self.assertEqual(logout.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_teacher_without_classes_and_link_removed_during_session(self):
        teacher = Teacher.objects.create(name="Teacher", email="teacher@example.com")
        link = TeacherAccount.objects.create(user=self.user, teacher=teacher)
        self.assert_identity(["classes.read", "reports.own"], teacher.pk)
        link.delete()
        identity = self.client.get("/api/auth/me/").json()
        self.assertEqual(identity["permissions"], [])
        self.assertIsNone(identity["teacher_id"])

    def test_unassigned_login_returns_no_permissions(self):
        self.assert_identity([])


@override_settings(
    SECURE_SSL_REDIRECT=False,
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
class RouteAccessTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.office = users.create_user("office")
        cls.office.groups.add(Group.objects.create(name="Office"))
        cls.admin = users.create_user("admin", is_staff=True)
        cls.admin.groups.add(Group.objects.create(name="Administrators"))
        cls.staff = users.create_user("staff", is_staff=True)
        cls.unassigned = users.create_user("unassigned")
        cls.tutor = users.create_user("tutor")
        teacher = Teacher.objects.create(name="Linked", email="linked@example.com")
        TeacherAccount.objects.create(user=cls.tutor, teacher=teacher)
        other = Teacher.objects.create(name="Other", email="other@example.com")
        cls.other_class = Class.objects.create(
            teacher=other, class_name="Maths", grade="Grade 9",
            day_of_week="Monday", time="10:00", monthly_fee="1000.00",
        )
        cls.student = Student.objects.create(student_id="T01", full_name="Test Student", grade="Grade 9")

    def test_shared_routes_resolve_and_reverse(self):
        routes = {
            "health/": "health-check", "auth/me/": "session-user",
            "auth/login/": "session-login", "auth/logout/": "session-logout",
            "auth/csrf/": "csrf-cookie", "auth/change-credentials/": "change-credentials",
            "teachers/": "teacher-list", "classes/": "class-list",
            "students/": "student-list", "students/7/fees/": "student-fees",
            "fees/": "fee-list", "fees/tracker/": "fee-tracker",
            "fees/record-payment/": "fee-record-payment",
            "fees/teacher-summary/": "fee-teacher-summary",
            "audit/": "audit-events", "statements/": "statements",
            "statements/finalize/": "statement-finalize",
            "statements/7/adjustments/": "statement-adjustments",
            "dashboard/": "dashboard", "settings/": "system-settings",
            "settings/export/": "settings-export", "settings/backup/": "settings-backup",
        }
        for suffix, name in routes.items():
            with self.subTest(name=name):
                path = "/api/" + suffix
                match = resolve(path)
                self.assertEqual(match.url_name, name)
                self.assertEqual(reverse(name, kwargs=match.kwargs), path)
        self.assertEqual(self.client.get("/api/health/").json(), {"status": "ok"})

    def test_office_can_read_registers_and_dashboard(self):
        self.client.force_authenticate(self.office)
        for path in ("teachers/", "students/", "classes/", "fees/", "fees/tracker/", "dashboard/"):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(f"/api/{path}").status_code, 200)

    def test_restricted_identities_cannot_use_office_routes(self):
        for user in (None, self.tutor, self.unassigned, self.staff):
            self.client.force_authenticate(user)
            for path in (
                "teachers/", "students/", f"students/{self.student.pk}/fees/",
                "dashboard/", "fees/", "fees/tracker/",
            ):
                with self.subTest(user=user, path=path):
                    self.assertEqual(self.client.get(f"/api/{path}").status_code, 403)
            for path in ("classes/", "students/", "fees/", "fees/record-payment/"):
                with self.subTest(user=user, path=path):
                    self.assertEqual(self.client.post(f"/api/{path}", {}, format="json").status_code, 403)

    def test_teacher_cannot_read_another_class_or_write_records(self):
        self.client.force_authenticate(self.tutor)
        path = f"/api/classes/{self.other_class.pk}/"
        self.assertEqual(self.client.get("/api/classes/").json(), [])
        self.assertEqual(self.client.get(path).status_code, 404)
        self.assertEqual(self.client.patch(path, {"grade": "Grade 10"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(path).status_code, 403)
        self.assertTrue(Class.objects.filter(pk=self.other_class.pk, grade="Grade 9").exists())
        self.assertFalse(AuditEvent.objects.exists())

    def test_settings_require_both_staff_status_and_a_grant(self):
        non_staff = get_user_model().objects.create_user("non_staff", is_superuser=True)
        for user in (self.office, self.staff, self.tutor, self.unassigned, non_staff):
            self.client.force_authenticate(user)
            for path in ("settings/", "settings/export/?type=students", "settings/backup/", "audit/"):
                with self.subTest(user=user, path=path):
                    response = self.client.get(f"/api/{path}")
                    self.assertEqual(response.status_code, 403)
                    self.assertEqual(response.json(), {"detail": "You do not have permission to perform this action."})
            self.assertEqual(self.client.patch("/api/settings/", {}, format="json").status_code, 403)
            self.assertEqual(self.client.post("/api/auth/change-credentials/", {}, format="json").status_code, 403)

        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get("/api/settings/").status_code, 200)
        self.assertEqual(self.client.get("/api/settings/export/?type=students").status_code, 200)
        self.assertEqual(self.client.get("/api/audit/").status_code, 200)

    def test_successful_delete_audits_the_original_id_once(self):
        self.client.force_authenticate(self.office)
        path = f"/api/students/{self.student.pk}/"
        self.assertEqual(self.client.delete(path).status_code, 204)
        self.assertEqual(self.client.delete(path).status_code, 404)
        event = AuditEvent.objects.get()
        self.assertEqual((event.action, event.actor, event.entity, event.entity_id, event.changes),
                         ("record.deleted", self.office, "Student", str(self.student.pk), {}))

    def test_failed_audit_write_rolls_back_deletion(self):
        self.client.force_authenticate(self.office)
        with patch("tuition.views.base.record_event", side_effect=RuntimeError("audit unavailable")):
            with self.assertRaisesRegex(RuntimeError, "audit unavailable"):
                self.client.delete(f"/api/students/{self.student.pk}/")
        self.assertTrue(Student.objects.filter(pk=self.student.pk).exists())
        self.assertFalse(AuditEvent.objects.exists())

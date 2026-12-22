from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser, Group
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models.deletion import ProtectedError
from django.test import Client, TestCase, override_settings

from tuition.models import Teacher
from tuition.models.account import TeacherAccount
from tuition.permissions import access_for, allows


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

    def test_login_requires_csrf_and_valid_credentials(self):
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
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

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .permissions import FeeAccess, OfficeAccess, SettingsAccess
from .views import (ClassViewSet, DashboardStatsView, FeeRecordViewSet, StudentViewSet,
                    TeacherViewSet, csrf_cookie, health_check, SessionLoginView,
                    session_logout, session_user, SystemSettingsView,
                    ChangeCredentialsView, SettingsExportView, DatabaseBackupView)
from .views.base import AuditedDestroyMixin


class ProtectedFeeRecordViewSet(AuditedDestroyMixin, FeeRecordViewSet):
    permission_classes = [FeeAccess]


def settings_view(view):
    classes = list(view.permission_classes)
    if SettingsAccess not in classes:
        classes.append(SettingsAccess)
    return view.as_view(permission_classes=classes)


router = DefaultRouter()
router.register("teachers", TeacherViewSet, basename="teacher")
router.register("classes", ClassViewSet, basename="class")
router.register("students", StudentViewSet, basename="student")
router.register("fees", ProtectedFeeRecordViewSet, basename="fee")
urlpatterns = [
    path("health/", health_check, name="health-check"),
    path("auth/csrf/", csrf_cookie, name="csrf-cookie"),
    path("auth/login/", SessionLoginView.as_view(), name="session-login"),
    path("auth/logout/", session_logout, name="session-logout"),
    path("auth/me/", session_user, name="session-user"),
    path("auth/change-credentials/", settings_view(ChangeCredentialsView), name="change-credentials"),
    path("settings/", settings_view(SystemSettingsView), name="system-settings"),
    path("settings/export/", settings_view(SettingsExportView), name="settings-export"),
    path("settings/backup/", settings_view(DatabaseBackupView), name="settings-backup"),
    path("", include("tuition.report_urls")),
    path("", include(router.urls)),
    path("dashboard/", DashboardStatsView.as_view(permission_classes=[OfficeAccess]), name="dashboard"),
]

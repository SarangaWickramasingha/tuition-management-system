from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import (ClassViewSet, DashboardStatsView, FeeRecordViewSet, StudentViewSet,
                    TeacherViewSet, csrf_cookie, health_check, SessionLoginView,
                    session_logout, session_user, SystemSettingsView,
                    ChangeCredentialsView, SettingsExportView, DatabaseBackupView)

router = DefaultRouter()
router.register("teachers", TeacherViewSet, basename="teacher")
router.register("classes", ClassViewSet, basename="class")
router.register("students", StudentViewSet, basename="student")
router.register("fees", FeeRecordViewSet, basename="fee")
urlpatterns = [
    path("health/", health_check, name="health-check"),
    path("auth/csrf/", csrf_cookie, name="csrf-cookie"),
    path("auth/login/", SessionLoginView.as_view(), name="session-login"),
    path("auth/logout/", session_logout, name="session-logout"),
    path("auth/me/", session_user, name="session-user"),
    path("auth/change-credentials/", ChangeCredentialsView.as_view(), name="change-credentials"),
    path("settings/", SystemSettingsView.as_view(), name="system-settings"),
    path("settings/export/", SettingsExportView.as_view(), name="settings-export"),
    path("settings/backup/", DatabaseBackupView.as_view(), name="settings-backup"),
    path("", include("tuition.report_urls")),
    path("", include(router.urls)),
    path("dashboard/", DashboardStatsView.as_view(), name="dashboard"),
]

"""Additional reporting endpoints live under the existing /api/ prefix."""

from django.urls import path

from tuition.views.audit import AuditEventListView

urlpatterns = [
    path("audit/", AuditEventListView.as_view(), name="audit-events"),
]

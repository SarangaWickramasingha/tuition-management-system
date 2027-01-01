"""Additional reporting endpoints live under the existing /api/ prefix."""

from django.urls import path

from tuition.views.audit import AuditEventListView
from tuition.views.reports import (
    StatementAdjustmentCreateView,
    StatementFinalizeView,
    StatementListView,
)

urlpatterns = [
    path("audit/", AuditEventListView.as_view(), name="audit-events"),
    path("statements/", StatementListView.as_view(), name="statements"),
    path("statements/finalize/", StatementFinalizeView.as_view(), name="statement-finalize"),
    path(
        "statements/<int:pk>/adjustments/",
        StatementAdjustmentCreateView.as_view(),
        name="statement-adjustments",
    ),
]

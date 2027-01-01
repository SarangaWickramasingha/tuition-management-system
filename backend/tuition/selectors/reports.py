"""Read-only database selectors for payout preview reports."""

from django.db.models import Count, Prefetch, Sum

from tuition.models import Class, FeeRecord
from tuition.models.statement import Adjustment, Statement
from tuition.permissions import access_for


def get_report_classes(teacher_id=None):
    """Return classes with teacher details and enrolled student counts."""
    classes = Class.objects.select_related("teacher")
    if teacher_id is not None:
        classes = classes.filter(teacher_id=teacher_id)
    return classes.annotate(
        enrolled_students=Count("students"),
    ).order_by("teacher__name", "class_name")


def get_paid_collections(month, year, teacher_id=None):
    """Return {class_id: total_paid} independently of enrollment counts."""
    # Querying fees separately avoids multiplying payment sums by enrolled students.
    fees = FeeRecord.objects.filter(
        month=month,
        year=year,
        status=FeeRecord.Status.PAID,
    )
    if teacher_id is not None:
        fees = fees.filter(tuition_class__teacher_id=teacher_id)
    return dict(
        fees.order_by()
        .values("tuition_class_id")
        .annotate(total=Sum("amount"))
        .values_list("tuition_class_id", "total")
    )


def _statement_queryset():
    return (
        Statement.objects.select_related("teacher", "finalized_by")
        .prefetch_related(
            Prefetch(
                "adjustments",
                queryset=Adjustment.objects.select_related("requester").order_by("created_at", "id"),
            )
        )
        .order_by("-year", "-month", "teacher_id")
    )


def get_statements_for_user(user, *, month=None, year=None, teacher_id=None):
    """Return finalized statements visible to user, scoped by captured teacher_id."""
    access = access_for(user)
    permissions = access["permissions"]

    qs = _statement_queryset()
    if "reports.all" in permissions:
        if teacher_id is not None:
            qs = qs.filter(teacher_id=teacher_id)
    elif "reports.own" in permissions and access["teacher_id"] is not None:
        linked_teacher_id = access["teacher_id"]
        if teacher_id is not None and teacher_id != linked_teacher_id:
            return Statement.objects.none()
        qs = qs.filter(teacher_id=linked_teacher_id)
    else:
        return Statement.objects.none()

    if month is not None:
        qs = qs.filter(month=month)
    if year is not None:
        qs = qs.filter(year=year)
    return qs


def get_statement_for_user(statement_id, user):
    """Return one finalized statement with adjustments visible to user, or None."""
    return get_statements_for_user(user).filter(pk=statement_id).first()

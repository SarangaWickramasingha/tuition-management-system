"""Read-only database selectors for payout preview reports."""

from django.db.models import Count, Sum

from tuition.models import Class, FeeRecord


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

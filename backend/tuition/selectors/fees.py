import re
from decimal import Decimal

from django.db.models import Count, Q, Sum
from rest_framework.exceptions import ValidationError

from tuition.models import FeeRecord
from tuition.permissions import allows
from tuition.serializers import FeeRecordSerializer


def balance_fields(fees):
    paid = fees.filter(status=FeeRecord.Status.PAID).aggregate(
        count=Count("pk"), amount=Sum("amount", default=Decimal("0.00")),
    )
    unpaid = list(fees.filter(status=FeeRecord.Status.UNPAID).select_related("student", "tuition_class"))
    return {
        "paid_fees_count": paid["count"],
        "unpaid_fees_count": len(unpaid),
        "total_fees_count": paid["count"] + len(unpaid),
        "paid_amount": paid["amount"],
        "unpaid_amount": sum((fee.amount for fee in unpaid), Decimal("0.00")),
        "unpaid_fees": FeeRecordSerializer(unpaid, many=True).data,
    }


def fee_queryset(user, params):
    """Return the authorized fee register with validated inclusive period filters."""
    if not allows(user, "office"):
        return FeeRecord.objects.none()

    queryset = FeeRecord.objects.select_related("student", "tuition_class")
    for key, field in (
        ("status", "status__iexact"),
        ("class_id", "tuition_class_id"),
        ("student_id", "student_id"),
        ("month", "month"),
        ("year", "year"),
    ):
        value = params.get(key)
        if value:
            queryset = queryset.filter(**{field: value})

    bounds = []
    for name in ("from_period", "to_period"):
        value = params.get(name)
        if not value:
            bounds.append(None)
            continue
        if not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", value):
            raise ValidationError({name: "Use YYYY-MM."})
        year, month = map(int, value.split("-"))
        if not 2000 <= year <= 2200:
            raise ValidationError({name: "Year outside range."})
        bounds.append((year, month))

    start, end = bounds
    if start and end and start > end:
        raise ValidationError({"to_period": "Range is reversed."})
    if start:
        year, month = start
        queryset = queryset.filter(Q(year__gt=year) | Q(year=year, month__gte=month))
    if end:
        year, month = end
        queryset = queryset.filter(Q(year__lt=year) | Q(year=year, month__lte=month))
    return queryset.order_by("-year", "-month", "pk")

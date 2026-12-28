from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import PermissionDenied
from rest_framework.exceptions import ValidationError

from tuition.models import FeeRecord
from tuition.permissions import allows
from tuition.services.audit import record_event


class PaymentConflict(Exception):
    def __init__(self, current):
        self.current = current
        super().__init__("Payment already confirmed.")


@transaction.atomic
def create_charge(validated, *, actor=None, after_insert=None):
    """Insert one monthly charge and translate only duplicate-key races."""
    keys = ("student", "tuition_class", "month", "year")
    lookup = {key: validated[key] for key in keys}
    try:
        # Isolate the insert so a constraint failure does not poison the outer
        # transaction and the duplicate lookup remains safe.
        with transaction.atomic():
            row = FeeRecord.objects.create(**validated)
    except IntegrityError as exc:
        if FeeRecord.objects.filter(**lookup).exists():
            raise ValidationError({
                "non_field_errors": [
                    "A fee record already exists for this student, class, and billing period."
                ]
            }) from exc
        raise
    if after_insert is not None:
        after_insert(row)
    else:
        record_event(actor=actor, action="fee.created", entity="FeeRecord", entity_id=row.pk,
                     changes={"amount": row.amount, "month": row.month, "year": row.year})
    return row


@transaction.atomic
def confirm_payment(*, actor, fee_id, paid_date, clock):
    if not allows(actor, "office"):
        raise PermissionDenied()
    day = paid_date or clock()
    changed = FeeRecord.objects.filter(
        pk=fee_id, status=FeeRecord.Status.UNPAID,
    ).update(status=FeeRecord.Status.PAID, paid_date=day)
    row = get_object_or_404(FeeRecord.objects.select_related("student", "tuition_class"), pk=fee_id)
    if changed:
        record_event(
            actor=actor, action="fee.paid", entity="FeeRecord", entity_id=row.pk,
            changes={"status": row.status, "paid_date": row.paid_date.isoformat()},
        )
    elif row.status != FeeRecord.Status.PAID or row.paid_date != day:
        raise PaymentConflict(row)
    return row

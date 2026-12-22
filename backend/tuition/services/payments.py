from django.db import IntegrityError, transaction
from rest_framework.exceptions import ValidationError

from tuition.models import FeeRecord


@transaction.atomic
def create_charge(validated, after_insert=None):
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
    return row

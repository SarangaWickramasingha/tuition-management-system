"""Payout calculation, statement finalization, and adjustment services."""

from collections import defaultdict
from decimal import Decimal, InvalidOperation, ROUND_HALF_EVEN

from django.db import IntegrityError, transaction

from tuition.models import FeeRecord, SystemSettings, Teacher
from tuition.models.statement import Adjustment, Statement
from tuition.selectors.reports import get_report_classes
from tuition.services.audit import record_event

MAX_REQUEST_KEY_LENGTH = Adjustment._meta.get_field("request_key").max_length
MAX_ADJUSTMENT_AMOUNT = Decimal("99999999.99")


class AdjustmentConflictError(Exception):
    """Raised when an adjustment request key is reused with different data."""


def _money_str(value):
    return str(Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_EVEN))


def _resolve_actor(actor):
    return actor if getattr(actor, "is_authenticated", False) else None


def split_collection(amount, rate):
    """Split a collected amount into (commission, teacher_payout) rounded half-even."""
    if not Decimal("0") <= rate <= Decimal("100"):
        raise ValueError("Rate must be between 0 and 100")
    cut = (amount * rate / Decimal("100")).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_EVEN
    )
    return cut, amount - cut


def build_statement_snapshot(teacher, month, year):
    """Build an immutable JSON-safe snapshot from paid FeeRecord rows."""
    if not 1 <= month <= 12 or not 2000 <= year <= 2200:
        raise ValueError("Month must be 1-12 and year must be 2000-2200.")

    settings = SystemSettings.get_solo()
    rate = settings.commission_percentage
    paid_records = list(
        FeeRecord.objects.filter(
            tuition_class__teacher_id=teacher.pk,
            month=month,
            year=year,
            status=FeeRecord.Status.PAID,
        )
        .select_related("tuition_class")
        .order_by("id")
    )

    totals_by_class = defaultdict(lambda: Decimal("0.00"))
    payment_ids_by_class = defaultdict(list)
    for record in paid_records:
        totals_by_class[record.tuition_class_id] += record.amount
        payment_ids_by_class[record.tuition_class_id].append(record.pk)

    classes = get_report_classes(teacher_id=teacher.pk)
    class_rows = []
    total_collected = Decimal("0.00")
    total_commission = Decimal("0.00")
    total_payout = Decimal("0.00")

    for tuition_class in classes:
        collected = totals_by_class.get(tuition_class.pk, Decimal("0.00"))
        commission, payout = split_collection(collected, rate)
        total_collected += collected
        total_commission += commission
        total_payout += payout
        class_rows.append({
            "class_id": tuition_class.pk,
            "class_name": tuition_class.class_name,
            "subject": teacher.subject,
            "teacher_id": teacher.pk,
            "teacher_name": teacher.name,
            "enrolled_students": tuition_class.enrolled_students,
            "total_collected": _money_str(collected),
            "system_commission": _money_str(commission),
            "teacher_payout": _money_str(payout),
            "payment_ids": payment_ids_by_class.get(tuition_class.pk, []),
        })

    return {
        "teacher_id": teacher.pk,
        "teacher_name": teacher.name,
        "year": year,
        "month": month,
        "total_collected": _money_str(total_collected),
        "system_commission": _money_str(total_commission),
        "teacher_payout": _money_str(total_payout),
        "commission_percentage": _money_str(rate),
        "currency": settings.currency,
        "payment_ids": [record.pk for record in paid_records],
        "classes": class_rows,
    }


@transaction.atomic
def freeze(*, actor, teacher_id, month, year, build_snapshot=None):
    """Atomically freeze a teacher's monthly payout statement and audit it once."""
    if not 1 <= month <= 12 or not 2000 <= year <= 2200:
        raise ValueError("Month must be 1-12 and year must be 2000-2200.")

    teacher = Teacher.objects.select_for_update().get(pk=teacher_id)
    existing = Statement.objects.filter(teacher=teacher, month=month, year=year).first()
    if existing is not None:
        return existing, False

    snapshot_builder = build_snapshot or build_statement_snapshot
    snapshot = snapshot_builder(teacher, month, year)
    try:
        with transaction.atomic():
            row = Statement.objects.create(
                teacher=teacher,
                month=month,
                year=year,
                finalized_by=_resolve_actor(actor),
                snapshot=snapshot,
            )
    except IntegrityError:
        return Statement.objects.get(teacher=teacher, month=month, year=year), False

    record_event(
        actor=actor,
        action="statement.finalized",
        entity="Statement",
        entity_id=row.pk,
        changes={"month": month, "year": year, "teacher_id": teacher.pk},
    )
    return row, True


@transaction.atomic
def record_adjustment(*, statement_id, actor, amount, reason, request_key):
    """Create a signed statement adjustment with request-key idempotency."""
    key = str(request_key or "").strip()
    if not key or len(key) > MAX_REQUEST_KEY_LENGTH:
        raise ValueError(f"Request key must be 1-{MAX_REQUEST_KEY_LENGTH} characters.")

    clean_reason = str(reason or "").strip()
    if not clean_reason:
        raise ValueError("Reason is required.")

    try:
        raw_amount = Decimal(str(amount))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError("Amount must be a valid decimal.") from exc
    if not raw_amount.is_finite():
        raise ValueError("Amount must be a finite decimal.")
    try:
        parsed_amount = raw_amount.quantize(Decimal("0.01"))
    except InvalidOperation as exc:
        raise ValueError("Amount exceeds the maximum supported value.") from exc
    if abs(parsed_amount) > MAX_ADJUSTMENT_AMOUNT:
        raise ValueError("Amount must be between -99999999.99 and 99999999.99.")

    statement = Statement.objects.select_for_update().get(pk=statement_id)
    existing = Adjustment.objects.filter(statement=statement, request_key=key).first()
    if existing is not None:
        if existing.amount == parsed_amount and existing.reason == clean_reason:
            return existing, False
        raise AdjustmentConflictError(
            "This request key was already used with a different adjustment."
        )

    try:
        with transaction.atomic():
            row = Adjustment.objects.create(
                statement=statement,
                amount=parsed_amount,
                reason=clean_reason,
                requester=_resolve_actor(actor),
                request_key=key,
            )
    except IntegrityError as exc:
        existing = Adjustment.objects.get(statement=statement, request_key=key)
        if existing.amount == parsed_amount and existing.reason == clean_reason:
            return existing, False
        raise AdjustmentConflictError(
            "This request key was already used with a different adjustment."
        ) from exc

    return row, True

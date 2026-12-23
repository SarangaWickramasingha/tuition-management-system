"""Audit event writer service."""

from tuition.models.audit import AuditEvent


ALLOWED_CHANGE_KEYS = frozenset(
    {
        "status",
        "paid_date",
        "amount",
        "commission_percentage",
        "previous_rate",
        "month",
        "year",
        "teacher_id",
        "currency",
    }
)


def record_event(*, actor, action, entity, entity_id, changes):
    """Persist an AuditEvent within the caller's database transaction."""
    filtered_changes = {
        key: str(value)
        for key, value in (changes or {}).items()
        if key in ALLOWED_CHANGE_KEYS
    }
    return AuditEvent.objects.create(
        actor=actor if getattr(actor, "is_authenticated", False) else None,
        action=action,
        entity=entity,
        entity_id=str(entity_id),
        changes=filtered_changes,
    )

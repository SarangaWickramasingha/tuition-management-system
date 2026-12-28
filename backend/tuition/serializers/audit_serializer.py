"""Read-only serializer for AuditEvent records."""

from rest_framework import serializers

from tuition.models.audit import AuditEvent


class AuditEventSerializer(serializers.ModelSerializer):
    actor = serializers.SlugRelatedField(slug_field="username", read_only=True)

    class Meta:
        model = AuditEvent
        fields = ("id", "actor", "action", "entity", "entity_id", "changes", "created_at")
        read_only_fields = fields

"""Read-only serializers for finalized statements and adjustments."""

from rest_framework import serializers

from tuition.models.statement import Adjustment, Statement


class AdjustmentSerializer(serializers.ModelSerializer):
    requester = serializers.SlugRelatedField(slug_field="username", read_only=True)

    class Meta:
        model = Adjustment
        fields = (
            "id",
            "statement",
            "amount",
            "reason",
            "requester",
            "request_key",
            "created_at",
        )
        read_only_fields = fields

    def create(self, validated_data):
        raise NotImplementedError("AdjustmentSerializer is read-only.")

    def update(self, instance, validated_data):
        raise NotImplementedError("AdjustmentSerializer is read-only.")


class StatementSerializer(serializers.ModelSerializer):
    teacher_id = serializers.IntegerField(read_only=True)
    teacher_name = serializers.CharField(source="teacher.name", read_only=True)
    finalized_by = serializers.SlugRelatedField(slug_field="username", read_only=True)
    adjustments = AdjustmentSerializer(many=True, read_only=True)

    class Meta:
        model = Statement
        fields = (
            "id",
            "teacher_id",
            "teacher_name",
            "year",
            "month",
            "snapshot",
            "finalized_by",
            "finalized_at",
            "adjustments",
        )
        read_only_fields = fields

    def create(self, validated_data):
        raise NotImplementedError("StatementSerializer is read-only.")

    def update(self, instance, validated_data):
        raise NotImplementedError("StatementSerializer is read-only.")

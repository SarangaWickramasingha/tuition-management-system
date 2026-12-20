from decimal import Decimal

from rest_framework import serializers

from .common import TrimmedCharField
from tuition.models import SystemSettings


class SystemSettingsSerializer(serializers.ModelSerializer):
    commission_percentage = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=Decimal("0.00"), max_value=Decimal("100.00"))
    institute_name = TrimmedCharField(min_length=2, max_length=150)
    phone = TrimmedCharField(max_length=20, allow_blank=True, required=False)
    address = TrimmedCharField(max_length=255, allow_blank=True, required=False)
    currency = TrimmedCharField(min_length=3, max_length=8)

    class Meta:
        model = SystemSettings
        fields = ("institute_name", "phone", "address", "commission_percentage", "currency", "updated_at")
        read_only_fields = ("updated_at",)

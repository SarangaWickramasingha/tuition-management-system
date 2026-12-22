from decimal import Decimal
import calendar

from django.utils import timezone
from rest_framework import serializers

from tuition.models import FeeRecord


class FeeRecordSerializer(serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.00"), error_messages={"invalid": "Enter a valid fee amount.", "min_value": "Amount cannot be negative."})
    month = serializers.IntegerField(min_value=1, max_value=12)
    year = serializers.IntegerField(min_value=2000, max_value=2200)
    paid_date = serializers.DateField(required=False, allow_null=True)
    status = serializers.ChoiceField(choices=FeeRecord.Status.choices, required=False, error_messages={"invalid_choice": "Choose Paid or Unpaid."})
    student_name = serializers.CharField(source="student.full_name", read_only=True)
    student_code = serializers.CharField(source="student.student_id", read_only=True)
    class_name = serializers.CharField(source="tuition_class.class_name", read_only=True)
    month_name = serializers.SerializerMethodField()

    class Meta:
        model = FeeRecord
        fields = "__all__"
        read_only_fields = ("created_at",)
        validators = []

    def get_month_name(self, obj):
        return calendar.month_name[obj.month]

    def validate(self, attrs):
        student = attrs.get("student", getattr(self.instance, "student", None))
        tuition_class = attrs.get("tuition_class", getattr(self.instance, "tuition_class", None))
        status = attrs.get("status", getattr(self.instance, "status", FeeRecord.Status.UNPAID))
        paid_date = attrs.get("paid_date", getattr(self.instance, "paid_date", None))
        # A saved charge remains payable after the student leaves the class.
        new_enrollment = (
            self.instance is None
            or student != self.instance.student
            or tuition_class != self.instance.tuition_class
        )
        if new_enrollment and student and tuition_class and not student.classes.filter(pk=tuition_class.pk).exists():
            raise serializers.ValidationError({"tuition_class": "Student is not enrolled in this class."})
        if status not in FeeRecord.Status.values:
            raise serializers.ValidationError({"status": "Choose Paid or Unpaid."})
        period = {
            "student": student,
            "tuition_class": tuition_class,
            "month": attrs.get("month", getattr(self.instance, "month", None)),
            "year": attrs.get("year", getattr(self.instance, "year", None)),
        }
        if all(period.values()):
            duplicates = FeeRecord.objects.filter(**period)
            if self.instance:
                duplicates = duplicates.exclude(pk=self.instance.pk)
            if duplicates.exists():
                raise serializers.ValidationError({"non_field_errors": "A fee record already exists for this student, class, and billing period."})
        if status == FeeRecord.Status.PAID:
            attrs["paid_date"] = paid_date or timezone.localdate()
        else:
            attrs["paid_date"] = None
        return attrs

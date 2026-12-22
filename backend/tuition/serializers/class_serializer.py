from decimal import Decimal

from rest_framework import serializers

from .common import WEEKDAYS, GRADES, TrimmedCharField
from tuition.models import Class, Teacher


class ClassSerializer(serializers.ModelSerializer):
    class_name = TrimmedCharField(min_length=2, max_length=100)
    grade = serializers.ChoiceField(choices=GRADES, error_messages={"invalid_choice": "Choose a grade from Grade 1 to Grade 13."})
    day_of_week = serializers.ChoiceField(choices=WEEKDAYS, error_messages={"invalid_choice": "Choose a day from Monday to Sunday."})
    time = serializers.TimeField(error_messages={"invalid": "Enter a valid start time."})
    end_time = serializers.TimeField(required=False, allow_null=True, error_messages={"invalid": "Enter a valid end time."})
    monthly_fee = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.00"), error_messages={"invalid": "Enter a valid fee amount.", "min_value": "Monthly fee cannot be negative."})
    teacher = serializers.PrimaryKeyRelatedField(queryset=Teacher.objects.all(), error_messages={"does_not_exist": "Select an existing teacher.", "required": "Select a teacher."})
    teacher_name = serializers.CharField(source="teacher.name", read_only=True)
    teacher_joined_date = serializers.DateField(source="teacher.joined_date", read_only=True)

    class Meta:
        model = Class
        fields = "__all__"
        read_only_fields = ("created_at", "teacher_joined_date")

    def validate_day_of_week(self, value):
        if value not in WEEKDAYS:
            raise serializers.ValidationError("Choose a day from Monday to Sunday.")
        return value

    def validate_class_name(self, value):
        if len(value) < 2:
            raise serializers.ValidationError("Class name must be at least 2 characters.")
        return value

    def validate(self, attrs):
        start = attrs.get("time", getattr(self.instance, "time", None))
        end = attrs.get("end_time", getattr(self.instance, "end_time", None))
        if end and start and end <= start:
            raise serializers.ValidationError({"end_time": "End time must be later than start time."})

        grade = attrs.get("grade", getattr(self.instance, "grade", None))
        if self.instance and grade != self.instance.grade:
            conflict = self.instance.students.exclude(grade=grade).order_by("full_name").values_list("full_name", flat=True).first()
            if conflict:
                raise serializers.ValidationError({"grade": f"Cannot change class grade while {conflict} is enrolled in a different grade."})
        return attrs

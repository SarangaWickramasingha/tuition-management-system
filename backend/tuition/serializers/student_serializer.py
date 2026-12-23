import re

from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .common import PHONE_RE, STUDENT_ID_RE, GRADES, TrimmedCharField
from tuition.models import Student


def validate_enrollment(instance, attrs):
    grade = attrs.get("grade", getattr(instance, "grade", None))
    selected = attrs.get("classes")
    if selected is None:
        selected = instance.classes.all() if instance else []
    if grade and any(course.grade != grade for course in selected):
        raise ValidationError({"classes": "Resolve classes outside this grade."})
    return attrs


class StudentSerializer(serializers.ModelSerializer):
    student_id = TrimmedCharField(
        min_length=2,
        max_length=20,
        error_messages={
            "blank": "Enter a student ID.",
            "min_length": "Student ID must be at least 2 characters.",
        },
    )
    full_name = TrimmedCharField(
        min_length=2,
        max_length=120,
        error_messages={
            "blank": "Enter the student's full name.",
            "min_length": "Name must be at least 2 characters.",
        },
    )
    grade = serializers.ChoiceField(
        choices=GRADES,
        error_messages={"invalid_choice": "Choose a grade from Grade 1 to Grade 13."},
    )
    parent_phone = TrimmedCharField(
        max_length=20,
        error_messages={"blank": "Enter a guardian phone number."},
    )
    address = TrimmedCharField(max_length=255, required=False, allow_blank=True)
    class_names = serializers.StringRelatedField(source="classes", many=True, read_only=True)

    class Meta:
        model = Student
        fields = "__all__"
        read_only_fields = ("joined_date",)
        validators = []

    def validate_student_id(self, value):
        if not STUDENT_ID_RE.fullmatch(value):
            raise serializers.ValidationError("Use letters, numbers, hyphens, or underscores only.")
        matches = Student.objects.filter(student_id__iexact=value)
        if self.instance:
            matches = matches.exclude(pk=self.instance.pk)
        if matches.exists():
            raise serializers.ValidationError("A student with this ID already exists.")
        return value

    def validate_full_name(self, value):
        if len(value) < 2:
            raise serializers.ValidationError("Name must be at least 2 characters.")
        return value

    def validate_parent_phone(self, value):
        digits = re.sub(r"\D", "", value)
        if not PHONE_RE.fullmatch(value) or not 9 <= len(digits) <= 15:
            raise serializers.ValidationError("Enter 9–15 digits, optionally starting with + and using spaces or hyphens.")
        return value

    def validate(self, attrs):
        if self.instance is not None:
            field_checks = (
                ("student_id", self.validate_student_id, self.instance.student_id.strip()),
                ("full_name", self.validate_full_name, self.instance.full_name.strip()),
                ("parent_phone", self.validate_parent_phone, self.instance.parent_phone.strip()),
            )
            field_errors = {}
            for name, check, current_value in field_checks:
                if name in attrs:
                    continue
                if name == "student_id" and len(current_value) < 2:
                    field_errors[name] = ["Student ID must be at least 2 characters."]
                    continue
                try:
                    check(current_value)
                except serializers.ValidationError as exc:
                    field_errors[name] = exc.detail
            if field_errors:
                raise ValidationError(field_errors)
        return validate_enrollment(self.instance, attrs)

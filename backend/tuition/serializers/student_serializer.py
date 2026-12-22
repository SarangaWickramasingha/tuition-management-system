import re

from rest_framework import serializers

from .common import PHONE_RE, STUDENT_ID_RE, GRADES, TrimmedCharField
from tuition.models import Student


class StudentSerializer(serializers.ModelSerializer):
    student_id = TrimmedCharField(min_length=2, max_length=20, error_messages={"blank": "Enter a student ID.", "min_length": "Student ID must be at least 2 characters."})
    full_name = TrimmedCharField(min_length=2, max_length=120, error_messages={"blank": "Enter the student's full name.", "min_length": "Name must be at least 2 characters."})
    grade = serializers.ChoiceField(choices=GRADES, error_messages={"invalid_choice": "Choose a grade from Grade 1 to Grade 13."})
    parent_phone = TrimmedCharField(max_length=20, error_messages={"blank": "Enter a guardian phone number."})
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
        grade = attrs.get("grade", getattr(self.instance, "grade", None))
        classes = attrs.get("classes")
        if grade and classes is not None:
            mismatched = [item.class_name for item in classes if item.grade != grade]
            if mismatched:
                raise serializers.ValidationError({"classes": "A student can only enroll in classes for the same grade."})
        return attrs

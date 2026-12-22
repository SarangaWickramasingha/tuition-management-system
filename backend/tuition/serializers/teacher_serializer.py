import re

from rest_framework import serializers

from .common import PHONE_RE, TEACHER_NAME_RE, TrimmedCharField
from tuition.models import Teacher


class TeacherSerializer(serializers.ModelSerializer):
    name = TrimmedCharField(min_length=2, max_length=100, error_messages={"blank": "Enter the teacher's name.", "min_length": "Name must be at least 2 characters."})
    subject = TrimmedCharField(min_length=2, max_length=100, error_messages={"blank": "Enter a subject.", "min_length": "Subject must be at least 2 characters."})
    phone = TrimmedCharField(max_length=20, error_messages={"blank": "Enter a phone number."})
    email = serializers.EmailField(error_messages={"blank": "Enter an email address.", "invalid": "Enter a valid email address."})
    class_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Teacher
        fields = "__all__"
        read_only_fields = ("joined_date", "class_count")
        validators = []

    def validate_name(self, value):
        if not TEACHER_NAME_RE.fullmatch(value):
            raise serializers.ValidationError("Use letters, spaces, and basic punctuation only.")
        return value

    def validate_subject(self, value):
        if len(value) < 2:
            raise serializers.ValidationError("Subject must be at least 2 characters.")
        return value

    def validate_phone(self, value):
        digits = re.sub(r"\D", "", value)
        if not PHONE_RE.fullmatch(value) or not 9 <= len(digits) <= 15:
            raise serializers.ValidationError("Enter 9–15 digits, optionally starting with + and using spaces or hyphens.")
        return value

    def validate_email(self, value):
        value = value.strip().lower()
        matches = Teacher.objects.filter(email__iexact=value)
        if self.instance:
            matches = matches.exclude(pk=self.instance.pk)
        if matches.exists():
            raise serializers.ValidationError("A teacher with this email address already exists.")
        return value

import re

from rest_framework import serializers


PHONE_RE = re.compile(r"^\+?[0-9][0-9\s-]{7,18}[0-9]$")
TEACHER_NAME_RE = re.compile(r"^[\w\s.'’\-]+$", re.UNICODE)
STUDENT_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
GRADES = tuple((f"Grade {number}", f"Grade {number}") for number in range(1, 14))


class TrimmedCharField(serializers.CharField):
    def to_internal_value(self, data):
        if isinstance(data, str):
            data = data.strip()
        return super().to_internal_value(data)

"""CSV export and file-based SQLite backup helpers."""

import csv
from io import StringIO
from pathlib import Path

from django.db import connection
from rest_framework.exceptions import ValidationError

from tuition.models import Class, FeeRecord, Student

BACKUP_FILENAME = "tuition-database.sqlite3"
BACKUP_CONTENT_TYPE = "application/x-sqlite3"
CSV_CONTENT_TYPE = "text/csv; charset=utf-8"


def _resolve_field(obj, field):
    value = obj
    for part in field.split("__"):
        value = getattr(value, part)
    return value if value is not None else ""


def _export_definitions():
    return {
        "students": (
            Student.objects.order_by("full_name"),
            ("student_id", "full_name", "grade", "parent_phone", "address", "joined_date"),
        ),
        "classes": (
            Class.objects.select_related("teacher").order_by("class_name"),
            ("class_name", "grade", "teacher__name", "day_of_week", "time", "end_time", "monthly_fee", "created_at"),
        ),
        "fees": (
            FeeRecord.objects.select_related("student", "tuition_class").order_by("-year", "-month"),
            ("student__student_id", "student__full_name", "tuition_class__class_name", "month", "year", "amount", "status", "paid_date"),
        ),
    }


def _is_in_memory_sqlite(name):
    if name is None:
        return False
    text = str(name)
    return (
        text == ":memory:"
        or text.startswith("file:memorydb_")
        or (text.startswith("file:") and "mode=memory" in text)
    )


def build_csv_export(export_type):
    """Build a UTF-8-SIG CSV payload and return (content, filename, content_type)."""
    exports = _export_definitions()
    if export_type not in exports:
        raise ValidationError({"type": "Choose students, classes, or fees."})

    queryset, fields = exports[export_type]
    output = StringIO()
    writer = csv.writer(output)
    writer.writerow(fields)
    for obj in queryset.iterator():
        writer.writerow([_resolve_field(obj, field) for field in fields])

    content = "\ufeff" + output.getvalue()
    filename = f"tuition-{export_type}.csv"
    return content, filename, CSV_CONTENT_TYPE


def open_sqlite_backup():
    """Validate file-based SQLite config and return (stream, filename, content_type)."""
    database = connection.settings_dict
    name = database.get("NAME")
    if connection.vendor != "sqlite" or _is_in_memory_sqlite(name):
        raise ValidationError({
            "detail": "Database backup download is available only when using a file-based SQLite database."
        })

    if not name:
        raise ValidationError({"detail": "The SQLite database file was not found."})

    path = name if isinstance(name, Path) else Path(str(name))
    if not path.is_file():
        raise ValidationError({"detail": "The SQLite database file was not found."})

    return path.open("rb"), BACKUP_FILENAME, BACKUP_CONTENT_TYPE

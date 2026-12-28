from django.db.models import Q

from tuition.models import FeeRecord, Student
from tuition.permissions import allows


def student_queryset(user, *, search="", grade=""):
    """Return authorized, filtered, stably ordered students with prefetched classes."""
    if not allows(user, "office"):
        return Student.objects.none()

    queryset = Student.objects.prefetch_related("classes").order_by("full_name", "pk")
    search_text = (search or "").strip()
    grade_text = (grade or "").strip()
    if search_text:
        queryset = queryset.filter(
            Q(full_name__icontains=search_text) | Q(student_id__icontains=search_text)
        )
    if grade_text:
        queryset = queryset.filter(grade__iexact=grade_text)
    return queryset


def history_for(authorized_student):
    """Return saved fees for an authorized student, including former classes, newest first."""
    return (
        FeeRecord.objects.filter(student=authorized_student)
        .select_related("student", "tuition_class")
        .order_by("-year", "-month", "-pk")
    )

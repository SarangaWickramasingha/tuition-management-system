from django.db.models import Count

from .base import ProtectedRecordViewSet
from tuition.models import Teacher
from tuition.serializers import TeacherSerializer


class TeacherViewSet(ProtectedRecordViewSet):
    protected_message = "This teacher still has classes. Reassign those classes before deleting the teacher."
    integrity_field = "email"
    integrity_message = "A teacher with this email address already exists."
    serializer_class = TeacherSerializer

    def get_queryset(self):
        return Teacher.objects.annotate(class_count=Count("classes")).order_by("name", "pk")

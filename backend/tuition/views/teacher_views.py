from .base import ProtectedRecordViewSet
from tuition.models import Teacher
from tuition.serializers import TeacherSerializer


class TeacherViewSet(ProtectedRecordViewSet):
    protected_message = "This teacher still has classes. Reassign those classes before deleting the teacher."
    queryset = Teacher.objects.all().order_by("name")
    serializer_class = TeacherSerializer

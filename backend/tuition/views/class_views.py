from .base import ProtectedRecordViewSet
from tuition.models import Class
from tuition.serializers import ClassSerializer


class ClassViewSet(ProtectedRecordViewSet):
    protected_message = "This class has saved fee records. Keep the class to preserve its payment history."
    serializer_class = ClassSerializer
    def get_queryset(self):
        qs = Class.objects.select_related("teacher").all().order_by("class_name")
        if grade := self.request.query_params.get("grade"): qs = qs.filter(grade__iexact=grade)
        if day := self.request.query_params.get("day"): qs = qs.filter(day_of_week__iexact=day)
        return qs

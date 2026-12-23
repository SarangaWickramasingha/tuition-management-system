from django.db import IntegrityError, transaction
from django.db.models import Q
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .base import ProtectedRecordViewSet
from tuition.models import FeeRecord, Student
from tuition.serializers import FeeRecordSerializer, StudentSerializer


class StudentViewSet(ProtectedRecordViewSet):
    protected_message = "This student has saved fee records. Keep the student to preserve their payment history."
    serializer_class = StudentSerializer

    def get_queryset(self):
        qs = Student.objects.prefetch_related("classes").all().order_by("full_name", "pk")
        if search := self.request.query_params.get("search"):
            qs = qs.filter(Q(full_name__icontains=search) | Q(student_id__icontains=search))
        if grade := self.request.query_params.get("grade"):
            qs = qs.filter(grade__iexact=grade)
        return qs

    def _save_with_code_check(self, serializer):
        try:
            with transaction.atomic():
                serializer.save()
        except IntegrityError:
            code = serializer.validated_data.get("student_id")
            if code:
                matches = Student.objects.filter(student_id__iexact=code)
                if serializer.instance:
                    matches = matches.exclude(pk=serializer.instance.pk)
                if matches.exists():
                    raise ValidationError({"student_id": ["A student with this ID already exists."]})
            raise

    def perform_create(self, serializer):
        self._save_with_code_check(serializer)

    def perform_update(self, serializer):
        self._save_with_code_check(serializer)

    @action(detail=True, methods=["get"], url_path="fees")
    def fees(self, request, pk=None):
        student = self.get_object()
        records = FeeRecord.objects.filter(student=student).select_related("tuition_class")
        return Response(FeeRecordSerializer(records, many=True).data)

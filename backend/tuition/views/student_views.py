from django.db import IntegrityError, transaction
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .base import ProtectedRecordViewSet
from tuition.models import Student
from tuition.pagination import list_response
from tuition.selectors.students import history_for, student_queryset
from tuition.serializers import FeeRecordSerializer, StudentSerializer


class StudentViewSet(ProtectedRecordViewSet):
    protected_message = "This student has saved fee records. Keep the student to preserve their payment history."
    serializer_class = StudentSerializer

    def get_queryset(self):
        if self.action == "list":
            return student_queryset(
                self.request.user,
                search=self.request.query_params.get("search", ""),
                grade=self.request.query_params.get("grade", ""),
            )
        return student_queryset(self.request.user)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        return list_response(self, queryset)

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
        records = history_for(student)
        return Response(FeeRecordSerializer(records, many=True).data)

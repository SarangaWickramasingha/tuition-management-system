from datetime import date

from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import reports
from tuition.models import Class, FeeRecord, Student
from tuition.serializers import FeeRecordSerializer
from tuition.services.payments import create_charge


class FeeRecordViewSet(viewsets.ModelViewSet):
    serializer_class = FeeRecordSerializer

    def perform_create(self, serializer):
        serializer.instance = create_charge(serializer.validated_data)

    def get_queryset(self):
        qs = FeeRecord.objects.select_related("student", "tuition_class").all()
        for key, field in (("status", "status__iexact"), ("class_id", "tuition_class_id"), ("month", "month"), ("year", "year"), ("student_id", "student_id")):
            value = self.request.query_params.get(key)
            if value: qs = qs.filter(**{field: value})
        return qs

    @staticmethod
    def billing_period(params):
        today = timezone.localdate()
        try:
            month = int(params.get("month", today.month))
            year = int(params.get("year", today.year))
        except (TypeError, ValueError):
            raise ValidationError({"period": "Month and year must be valid numbers."})
        if not 1 <= month <= 12 or not 2000 <= year <= 2200:
            raise ValidationError({"period": "Choose a valid billing month and year."})
        return month, year

    @action(detail=False, methods=["get"], url_path="teacher-summary")
    def teacher_summary(self, request):
        month, year = self.billing_period(request.query_params)
        return reports.teacher_summary(request, month, year)

    @action(detail=False, methods=["get"], url_path="tracker")
    def tracker(self, request):
        month, year = self.billing_period(request.query_params)
        records = self.get_queryset().filter(month=month, year=year)
        return Response([
            {**row, "record_exists": True}
            for row in self.get_serializer(records, many=True).data
        ])

    @action(detail=False, methods=["post"], url_path="record-payment")
    def record_payment(self, request):
        try:
            student_id = int(request.data.get("student"))
            class_id = int(request.data.get("tuition_class"))
            month = int(request.data.get("month"))
            year = int(request.data.get("year"))
        except (TypeError, ValueError):
            raise ValidationError({"detail": "Student, class, month and year are required."})

        if not 1 <= month <= 12 or not 2000 <= year <= 2200:
            raise ValidationError({"period": "Choose a valid billing month and year."})
        lookup = dict(student_id=student_id, tuition_class_id=class_id, month=month, year=year)
        record = FeeRecord.objects.filter(**lookup).first()
        # Older clients can still explicitly create and pay in a single request.
        if record is None:
            student = Student.objects.filter(pk=student_id, classes__pk=class_id).first()
            if not student:
                raise ValidationError({"student": "Student is not enrolled in this class."})
            tuition_class = Class.objects.select_related("teacher").get(pk=class_id)
            eligible_from = max(student.joined_date, tuition_class.created_at, tuition_class.teacher.joined_date)
            if date(year, month, 1) < eligible_from.replace(day=1):
                raise ValidationError({"period": "This billing period is before the student, teacher or class registration date."})
            record, _ = FeeRecord.objects.get_or_create(**lookup, defaults={"amount": tuition_class.monthly_fee})
        if record.status != FeeRecord.Status.PAID:
            record.status = FeeRecord.Status.PAID
            record.paid_date = timezone.localdate()
            record.save(update_fields=("status", "paid_date"))
        return Response(FeeRecordSerializer(record).data)

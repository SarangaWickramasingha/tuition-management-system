from datetime import date

from django.db import transaction
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from . import reports
from tuition.models import Class, FeeRecord, Student
from tuition.observability import log_event
from tuition.serializers import FeeRecordSerializer
from tuition.permissions import allows
from tuition.pagination import list_response
from tuition.selectors.fees import fee_queryset
from tuition.services.payments import PaymentConflict, confirm_payment, create_charge


class FeeRecordViewSet(viewsets.ModelViewSet):
    serializer_class = FeeRecordSerializer

    def perform_create(self, serializer):
        if not allows(self.request.user, "office"):
            raise PermissionDenied()
        serializer.instance = create_charge(serializer.validated_data, actor=self.request.user)

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if self.action == "teacher_summary":
            if not (allows(request.user, "reports.all") or allows(request.user, "reports.own")):
                raise PermissionDenied()
        elif not allows(request.user, "office"):
            raise PermissionDenied()

    def get_queryset(self):
        qs = FeeRecord.objects.select_related("student", "tuition_class").all()
        for key, field in (("status", "status__iexact"), ("class_id", "tuition_class_id"), ("month", "month"), ("year", "year"), ("student_id", "student_id")):
            value = self.request.query_params.get(key)
            if value: qs = qs.filter(**{field: value})
        return qs

    def list(self, request, *args, **kwargs):
        queryset = fee_queryset(request.user, request.query_params)
        return list_response(self, queryset, include_total=True)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        proposed = serializer.validated_data
        if proposed.get("status", instance.status) == FeeRecord.Status.PAID:
            unrelated = set(proposed) - {"status", "paid_date"}
            if unrelated:
                raise ValidationError({"detail": "A payment confirmation cannot change fee details."})
            try:
                row = confirm_payment(
                    actor=request.user, fee_id=instance.pk,
                    paid_date=proposed.get("paid_date"), clock=timezone.localdate,
                )
            except PaymentConflict as exc:
                log_event(request, "fee.payment_conflict", 409)
                return Response({"detail": str(exc), "current": self.get_serializer(exc.current).data}, status=409)
            return Response(self.get_serializer(row).data)
        if instance.status == FeeRecord.Status.PAID:
            raise ValidationError({"status": "A confirmed payment cannot be changed."})
        self.perform_update(serializer)
        return Response(serializer.data)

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
        with transaction.atomic():
            record = FeeRecord.objects.filter(**lookup).first()
            # Preserve legacy eligibility checks, but send settlement through the
            # same idempotent payment service as PATCH/PUT.
            if record is None:
                student = Student.objects.filter(pk=student_id, classes__pk=class_id).first()
                if not student:
                    raise ValidationError({"student": "Student is not enrolled in this class."})
                try:
                    tuition_class = Class.objects.select_related("teacher").get(pk=class_id)
                except Class.DoesNotExist as exc:
                    raise ValidationError({"tuition_class": "Choose a valid class."}) from exc
                eligible_from = max(student.joined_date, tuition_class.created_at, tuition_class.teacher.joined_date)
                if date(year, month, 1) < eligible_from.replace(day=1):
                    raise ValidationError({"period": "This billing period is before the student, teacher or class registration date."})
                record = create_charge({
                    **lookup, "amount": tuition_class.monthly_fee, "status": FeeRecord.Status.UNPAID,
                }, actor=request.user)
            else:
                record = self.get_queryset().get(pk=record.pk)
            try:
                record = confirm_payment(
                    actor=request.user, fee_id=record.pk, paid_date=None, clock=timezone.localdate,
                )
            except PaymentConflict as exc:
                log_event(request, "fee.payment_conflict", 409)
                return Response({"detail": str(exc), "current": FeeRecordSerializer(exc.current).data}, status=409)
        return Response(FeeRecordSerializer(record).data)

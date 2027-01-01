from decimal import Decimal

from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import BasePermission, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from tuition.models import SystemSettings, Teacher
from tuition.models.statement import Statement
from tuition.permissions import access_for, allows
from tuition.selectors.reports import (
    get_paid_collections,
    get_report_classes,
    get_statement_for_user,
    get_statements_for_user,
)
from tuition.serializers.report_serializer import AdjustmentSerializer, StatementSerializer
from tuition.services.payouts import (
    AdjustmentConflictError,
    freeze,
    record_adjustment,
    split_collection,
)


class CanReadStatements(BasePermission):
    def has_permission(self, request, view):
        access = access_for(request.user)
        permissions = access["permissions"]
        return "reports.all" in permissions or (
            "reports.own" in permissions and access["teacher_id"] is not None
        )


class CanFinalizeStatements(BasePermission):
    def has_permission(self, request, view):
        return allows(request.user, "statements.finalize")


def _parse_int(value, field_name):
    if isinstance(value, (bool, float)) or value is None or value == "":
        raise ValidationError({field_name: f"{field_name} must be a valid integer."})
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            raise ValidationError({field_name: f"{field_name} must be a valid integer."})
        try:
            return int(stripped)
        except ValueError:
            raise ValidationError({field_name: f"{field_name} must be a valid integer."})
    raise ValidationError({field_name: f"{field_name} must be a valid integer."})


def _parse_period_values(month_raw, year_raw):
    month = _parse_int(month_raw, "month")
    year = _parse_int(year_raw, "year")
    if not 1 <= month <= 12 or not 2000 <= year <= 2200:
        raise ValidationError({"period": "Choose a valid billing month and year."})
    return month, year


def teacher_summary(request, month, year):
    access = access_for(request.user)
    permissions = access["permissions"]
    if "reports.all" in permissions:
        scope_teacher_id = None
    elif "reports.own" in permissions and access["teacher_id"] is not None:
        scope_teacher_id = access["teacher_id"]
    else:
        raise PermissionDenied()

    commission_percentage = SystemSettings.get_solo().commission_percentage
    collections = get_paid_collections(month, year, teacher_id=scope_teacher_id)
    classes = get_report_classes(teacher_id=scope_teacher_id)

    class_rows = []
    payouts_by_teacher = {}
    for tuition_class in classes:
        collected = collections.get(tuition_class.pk, Decimal("0.00"))
        commission, payout = split_collection(collected, commission_percentage)
        teacher_id = tuition_class.teacher_id
        if teacher_id not in payouts_by_teacher:
            payouts_by_teacher[teacher_id] = {
                "teacher_id": teacher_id,
                "teacher_name": tuition_class.teacher.name,
                "total_collected": Decimal("0.00"),
                "system_commission": Decimal("0.00"),
                "teacher_payout": Decimal("0.00"),
            }
        summary = payouts_by_teacher[teacher_id]
        summary["total_collected"] += collected
        summary["system_commission"] += commission
        summary["teacher_payout"] += payout
        class_rows.append({
            "class_id": tuition_class.id,
            "class_name": tuition_class.class_name,
            "subject": tuition_class.teacher.subject,
            "teacher_id": teacher_id,
            "teacher_name": tuition_class.teacher.name,
            "enrolled_students": tuition_class.enrolled_students,
            "total_collected": collected,
            "system_commission": commission,
            "teacher_payout": payout,
        })

    return Response({
        "month": month,
        "year": year,
        "commission_percentage": commission_percentage,
        "classes": class_rows,
        "teachers": list(payouts_by_teacher.values()),
        "totals": {
            "total_collected": sum((row["total_collected"] for row in class_rows), Decimal("0.00")),
            "system_commission": sum((row["system_commission"] for row in class_rows), Decimal("0.00")),
            "teacher_payout": sum((row["teacher_payout"] for row in class_rows), Decimal("0.00")),
        },
    })


class StatementListView(APIView):
    permission_classes = [IsAuthenticated, CanReadStatements]

    def get(self, request):
        params = request.query_params
        month = None
        year = None
        teacher_id = None

        month_raw = params.get("month", "").strip()
        if month_raw:
            month = _parse_int(month_raw, "month")
            if not 1 <= month <= 12:
                raise ValidationError({"month": "Month must be between 1 and 12."})

        year_raw = params.get("year", "").strip()
        if year_raw:
            year = _parse_int(year_raw, "year")
            if not 2000 <= year <= 2200:
                raise ValidationError({"year": "Year must be between 2000 and 2200."})

        teacher_raw = params.get("teacher_id", "").strip()
        if teacher_raw:
            teacher_id = _parse_int(teacher_raw, "teacher_id")

        statements = get_statements_for_user(
            request.user, month=month, year=year, teacher_id=teacher_id,
        )
        return Response(StatementSerializer(statements, many=True).data)


class StatementFinalizeView(APIView):
    permission_classes = [IsAuthenticated, IsAdminUser, CanFinalizeStatements]

    def post(self, request):
        teacher_id = _parse_int(request.data.get("teacher_id"), "teacher_id")
        month, year = _parse_period_values(request.data.get("month"), request.data.get("year"))
        try:
            statement, created = freeze(
                actor=request.user,
                teacher_id=teacher_id,
                month=month,
                year=year,
            )
        except Teacher.DoesNotExist:
            raise ValidationError({"teacher_id": "Select an existing teacher."})
        except ValueError as exc:
            raise ValidationError({"detail": str(exc)})

        hydrated = get_statement_for_user(statement.pk, request.user)
        return Response(
            StatementSerializer(hydrated).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class StatementAdjustmentCreateView(APIView):
    permission_classes = [IsAuthenticated, IsAdminUser, CanFinalizeStatements]

    def post(self, request, pk):
        try:
            adjustment, created = record_adjustment(
                statement_id=pk,
                actor=request.user,
                amount=request.data.get("amount"),
                reason=request.data.get("reason"),
                request_key=request.data.get("request_key"),
            )
        except Statement.DoesNotExist:
            raise NotFound("Statement not found.")
        except AdjustmentConflictError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
        except ValueError as exc:
            raise ValidationError({"detail": str(exc)})

        return Response(
            AdjustmentSerializer(adjustment).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

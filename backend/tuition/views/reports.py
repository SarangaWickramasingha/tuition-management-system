from decimal import Decimal

from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from tuition.models import SystemSettings
from tuition.permissions import access_for
from tuition.selectors.reports import get_paid_collections, get_report_classes
from tuition.services.payouts import split_collection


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

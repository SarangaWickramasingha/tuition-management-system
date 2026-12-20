from decimal import Decimal

from django.db.models import Count, Sum
from rest_framework.response import Response

from tuition.models import Class, FeeRecord, SystemSettings


def teacher_summary(request, month, year):
    commission_percentage = SystemSettings.get_solo().commission_percentage
    # A join to both enrollments and fees would repeat each payment per student.
    collections = dict(
        FeeRecord.objects.filter(month=month, year=year, status=FeeRecord.Status.PAID)
        .order_by().values("tuition_class_id").annotate(total=Sum("amount"))
        .values_list("tuition_class_id", "total")
    )
    classes = Class.objects.select_related("teacher").annotate(
        enrolled_students=Count("students"),
    ).order_by("teacher__name", "class_name")

    class_rows = []
    payouts_by_teacher = {}
    for tuition_class in classes:
        collected = collections.get(tuition_class.pk, Decimal("0.00"))
        commission = (collected * commission_percentage / Decimal("100")).quantize(Decimal("0.01"))
        payout = collected - commission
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

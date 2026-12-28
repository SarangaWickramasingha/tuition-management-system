from decimal import Decimal

from django.db.models import Count, Sum
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from rest_framework.views import APIView

from tuition.models import Class, FeeRecord, Student, Teacher
from tuition.serializers import FeeRecordSerializer
from tuition.permissions import allows


class DashboardStatsView(APIView):
    def get(self, request):
        if not allows(request.user, "office"):
            raise PermissionDenied()
        paid = FeeRecord.objects.filter(status=FeeRecord.Status.PAID).aggregate(
            count=Count("pk"), amount=Sum("amount", default=Decimal("0.00")),
        )
        unpaid = list(
            FeeRecord.objects.filter(status=FeeRecord.Status.UNPAID)
            .select_related("student", "tuition_class")
        )
        return Response({
            "total_students": Student.objects.count(),
            "total_teachers": Teacher.objects.count(),
            "total_classes": Class.objects.count(),
            "paid_fees_count": paid["count"],
            "unpaid_fees_count": len(unpaid),
            "total_fees_count": paid["count"] + len(unpaid),
            "paid_amount": paid["amount"],
            "unpaid_amount": sum((fee.amount for fee in unpaid), Decimal("0.00")),
            "unpaid_fees": FeeRecordSerializer(unpaid, many=True).data,
        })

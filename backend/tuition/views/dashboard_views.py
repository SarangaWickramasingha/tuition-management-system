from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from rest_framework.views import APIView

from tuition.models import Class, FeeRecord, Student, Teacher
from tuition.permissions import allows
from tuition.selectors.fees import balance_fields


class DashboardStatsView(APIView):
    def get(self, request):
        if not allows(request.user, "office"):
            raise PermissionDenied()
        return Response({
            "total_students": Student.objects.count(),
            "total_teachers": Teacher.objects.count(),
            "total_classes": Class.objects.count(),
            **balance_fields(FeeRecord.objects.all()),
        })

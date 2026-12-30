from tuition.pagination import list_response
from tuition.permissions import ClassAccess
from tuition.selectors.classes import scoped_classes
from tuition.serializers import ClassSerializer

from .base import ProtectedRecordViewSet


class ClassViewSet(ProtectedRecordViewSet):
    permission_classes = [ClassAccess]
    protected_message = "This class has saved fee records. Keep the class to preserve its payment history."
    serializer_class = ClassSerializer
    pagination_class = None

    def get_queryset(self):
        return scoped_classes(
            self.request.user,
            grade=self.request.query_params.get("grade"),
            day=self.request.query_params.get("day"),
        )

    def list(self, request, *args, **kwargs):
        return list_response(self, self.filter_queryset(self.get_queryset()))

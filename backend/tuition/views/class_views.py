from rest_framework.exceptions import PermissionDenied

from .base import ProtectedRecordViewSet
from tuition.permissions import allows
from tuition.selectors.classes import scoped_classes
from tuition.serializers import ClassSerializer


class ClassViewSet(ProtectedRecordViewSet):
    protected_message = "This class has saved fee records. Keep the class to preserve its payment history."
    serializer_class = ClassSerializer
    pagination_class = None

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if self.action in {"list", "retrieve", "metadata"}:
            if not allows(request.user, "classes.read"):
                raise PermissionDenied()
        elif not allows(request.user, "office"):
            raise PermissionDenied()

    def get_queryset(self):
        return scoped_classes(
            self.request.user,
            grade=self.request.query_params.get("grade"),
            day=self.request.query_params.get("day"),
        )

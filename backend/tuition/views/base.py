from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from rest_framework import status, viewsets
from rest_framework.response import Response

from tuition.permissions import OfficeAccess
from tuition.services.audit import record_event


class AuditedDestroyMixin:
    protected_message = "Other records still depend on this record."

    def destroy(self, request, *args, **kwargs):
        try:
            with transaction.atomic():
                instance = self.get_object()
                entity_id = instance.pk
                self.perform_destroy(instance)
                record_event(
                    actor=request.user,
                    action="record.deleted",
                    entity=instance._meta.object_name,
                    entity_id=entity_id,
                    changes={},
                )
        except ProtectedError:
            return Response(
                {"detail": self.protected_message},
                status=status.HTTP_409_CONFLICT,
            )

        return Response(status=status.HTTP_204_NO_CONTENT)

    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError) and getattr(self, "integrity_message", None):
            field = getattr(self, "integrity_field", "detail")
            return Response(
                {field: self.integrity_message},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().handle_exception(exc)


class ProtectedRecordViewSet(AuditedDestroyMixin, viewsets.ModelViewSet):
    permission_classes = [OfficeAccess]

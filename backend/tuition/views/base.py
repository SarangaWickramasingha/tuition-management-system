from django.db import IntegrityError
from django.db.models import ProtectedError
from rest_framework import status
from rest_framework import viewsets
from rest_framework.response import Response


class ProtectedRecordViewSet(viewsets.ModelViewSet):
    def destroy(self, request, *args, **kwargs):
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response({"detail": self.protected_message}, status=409)

    def handle_exception(self, exc):
        if isinstance(exc, IntegrityError) and getattr(self, "integrity_message", None):
            field = getattr(self, "integrity_field", "detail")
            return Response({field: self.integrity_message}, status=status.HTTP_400_BAD_REQUEST)
        return super().handle_exception(exc)

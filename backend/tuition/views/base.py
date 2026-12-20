from django.db.models import ProtectedError
from rest_framework import viewsets
from rest_framework.response import Response


class ProtectedRecordViewSet(viewsets.ModelViewSet):
    def destroy(self, request, *args, **kwargs):
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response({"detail": self.protected_message}, status=409)

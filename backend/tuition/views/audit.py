"""Read-only audit history API view."""

from rest_framework.exceptions import ValidationError
from rest_framework.permissions import BasePermission, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from tuition.models.audit import AuditEvent
from tuition.permissions import allows
from tuition.serializers.audit_serializer import AuditEventSerializer


class CanReadAudit(BasePermission):
    def has_permission(self, request, view):
        return allows(request.user, "audit.read")


class AuditEventListView(APIView):
    permission_classes = [IsAuthenticated, IsAdminUser, CanReadAudit]

    def get(self, request):
        events = AuditEvent.objects.select_related("actor").order_by("-created_at", "-id")
        action = request.query_params.get("action", "").strip()
        if action:
            events = events.filter(action=action)
        actor = request.query_params.get("actor", "").strip()
        if actor:
            try:
                actor_id = int(actor)
            except (TypeError, ValueError):
                raise ValidationError({"actor": "Actor must be a valid user ID."})
            events = events.filter(actor_id=actor_id)
        return Response(AuditEventSerializer(events, many=True).data)

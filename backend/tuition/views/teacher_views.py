from django.db import transaction
from django.db.models import Count
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from .base import ProtectedRecordViewSet
from tuition.models import Teacher
from tuition.pagination import list_response
from tuition.serializers import TeacherSerializer
from tuition.services.audit import record_event


class TeacherViewSet(ProtectedRecordViewSet):
    protected_message = "This teacher still has classes. Reassign those classes before deleting the teacher."
    integrity_field = "email"
    integrity_message = "A teacher with this email address already exists."
    serializer_class = TeacherSerializer
    pagination_class = None

    def get_queryset(self):
        return Teacher.objects.annotate(class_count=Count("classes")).order_by("name", "pk")

    def list(self, request, *args, **kwargs):
        return list_response(self, self.filter_queryset(self.get_queryset()))

    @action(detail=True, methods=["post"], url_path="reassign-classes")
    def reassign_classes(self, request, pk=None):
        teacher = self.get_object()
        target_id = request.data.get("teacher")
        try:
            target = Teacher.objects.get(pk=target_id)
        except (Teacher.DoesNotExist, ValueError, TypeError):
            raise serializers.ValidationError({"teacher": "Select an existing teacher."})
        if target.pk == teacher.pk:
            raise serializers.ValidationError({"teacher": "Choose a different teacher."})

        classes = list(teacher.classes.order_by("pk"))
        with transaction.atomic():
            for item in classes:
                item.teacher = target
                item.save(update_fields=["teacher"])
                record_event(
                    actor=request.user,
                    action="classes.reassigned",
                    entity="Class",
                    entity_id=item.pk,
                    changes={"teacher_id": target.pk},
                )
        return Response({
            "reassigned": len(classes),
            "teacher": target.pk,
            "teacher_name": target.name,
        })

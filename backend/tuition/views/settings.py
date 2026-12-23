from io import StringIO
from pathlib import Path
import csv

from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import connection, transaction
from django.http import HttpResponse, FileResponse
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from tuition.models import Class, FeeRecord, Student, SystemSettings
from tuition.serializers import SystemSettingsSerializer
from tuition.services.audit import record_event


class SystemSettingsView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        return Response(SystemSettingsSerializer(SystemSettings.get_solo()).data)

    def put(self, request):
        return self._update(request)

    def patch(self, request):
        return self._update(request, partial=True)

    def _update(self, request, partial=False):
        with transaction.atomic():
            settings, _ = SystemSettings.objects.select_for_update().get_or_create(pk=1)
            previous_rate = settings.commission_percentage
            previous_currency = settings.currency
            serializer = SystemSettingsSerializer(settings, data=request.data, partial=partial)
            serializer.is_valid(raise_exception=True)
            updated = serializer.save()

            commission_changed = updated.commission_percentage != previous_rate
            currency_changed = updated.currency != previous_currency
            if commission_changed:
                changes = {
                    "commission_percentage": updated.commission_percentage,
                    "previous_rate": previous_rate,
                }
                if currency_changed:
                    changes["currency"] = updated.currency
                record_event(
                    actor=request.user,
                    action="commission_updated",
                    entity="SystemSettings",
                    entity_id=updated.pk,
                    changes=changes,
                )
            elif currency_changed:
                record_event(
                    actor=request.user,
                    action="settings_updated",
                    entity="SystemSettings",
                    entity_id=updated.pk,
                    changes={"currency": updated.currency},
                )
        return Response(serializer.data)


class ChangeCredentialsView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request):
        user = request.user
        current_username = str(request.data.get("current_username", "")).strip()
        current_password = request.data.get("current_password", "")
        if current_username != user.get_username() or not user.check_password(current_password):
            raise ValidationError({"current_credentials": "Current username or password is incorrect."})

        new_username = str(request.data.get("new_username", "")).strip()
        new_password = request.data.get("new_password", "")
        confirm_password = request.data.get("confirm_new_password", "")
        if not new_username and not new_password:
            raise ValidationError({"new_username": "Enter a new username or password to change."})
        if new_username:
            username_field = user._meta.get_field(user.USERNAME_FIELD)
            if len(new_username) > username_field.max_length:
                raise ValidationError({"new_username": f"Username cannot exceed {username_field.max_length} characters."})
            try:
                username_field.run_validators(new_username)
            except DjangoValidationError as error:
                raise ValidationError({"new_username": list(error.messages)})
            if user.__class__.objects.exclude(pk=user.pk).filter(username__iexact=new_username).exists():
                raise ValidationError({"new_username": "That username is already in use."})
        if new_password:
            if new_password != confirm_password:
                raise ValidationError({"confirm_new_password": "The new passwords do not match."})
            try:
                validate_password(new_password, user=user)
            except Exception as error:
                raise ValidationError({"new_password": list(error.messages)})
            user.set_password(new_password)
        elif confirm_password:
            raise ValidationError({"new_password": "Enter a new password to confirm it."})
        if new_username:
            user.username = new_username
        user.save()
        update_session_auth_hash(request, user)
        return Response({"detail": "Admin credentials updated.", "username": user.get_username()})


class SettingsExportView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        export_type = request.query_params.get("type", "")
        exports = {
            "students": (Student.objects.order_by("full_name"), ("student_id", "full_name", "grade", "parent_phone", "address", "joined_date")),
            "classes": (Class.objects.select_related("teacher").order_by("class_name"), ("class_name", "grade", "teacher__name", "day_of_week", "time", "end_time", "monthly_fee", "created_at")),
            "fees": (FeeRecord.objects.select_related("student", "tuition_class").order_by("-year", "-month"), ("student__student_id", "student__full_name", "tuition_class__class_name", "month", "year", "amount", "status", "paid_date")),
        }
        if export_type not in exports:
            raise ValidationError({"type": "Choose students, classes, or fees."})
        queryset, fields = exports[export_type]
        output = StringIO()
        writer = csv.writer(output)
        writer.writerow(fields)
        for obj in queryset.iterator():
            writer.writerow([self._resolve(obj, field) for field in fields])
        response = HttpResponse("\ufeff" + output.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="tuition-{export_type}.csv"'
        return response

    @staticmethod
    def _resolve(obj, field):
        value = obj
        for part in field.split("__"):
            value = getattr(value, part)
        return value if value is not None else ""


class DatabaseBackupView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        database = connection.settings_dict
        if connection.vendor != "sqlite" or database.get("NAME") == ":memory:":
            raise ValidationError({"detail": "Database backup download is available only when using a file-based SQLite database."})
        path = Path(database["NAME"])
        if not path.is_file():
            raise ValidationError({"detail": "The SQLite database file was not found."})
        return FileResponse(path.open("rb"), as_attachment=True, filename="tuition-database.sqlite3", content_type="application/x-sqlite3")

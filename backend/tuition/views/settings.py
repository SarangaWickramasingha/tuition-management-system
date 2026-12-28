from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.http import FileResponse, HttpResponse
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from tuition.models import SystemSettings
from tuition.observability import log_event
from tuition.permissions import SettingsAccess
from tuition.serializers import SystemSettingsSerializer
from tuition.services.audit import record_event
from tuition.services.exports import build_csv_export, open_sqlite_backup


class SystemSettingsView(APIView):
    permission_classes = [IsAdminUser, SettingsAccess]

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
        log_event(request, "settings.updated", 200)
        return Response(serializer.data)


class ChangeCredentialsView(APIView):
    permission_classes = [IsAdminUser, SettingsAccess]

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
        log_event(request, "auth.credentials_changed", 200)
        return Response({"detail": "Admin credentials updated.", "username": user.get_username()})


class SettingsExportView(APIView):
    permission_classes = [IsAdminUser, SettingsAccess]

    def get(self, request):
        export_type = request.query_params.get("type", "")
        try:
            content, filename, content_type = build_csv_export(export_type)
        except ValidationError:
            log_event(request, "export.failed", 400)
            raise
        response = HttpResponse(content, content_type=content_type)
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


class DatabaseBackupView(APIView):
    permission_classes = [IsAdminUser, SettingsAccess]

    def get(self, request):
        try:
            stream, filename, content_type = open_sqlite_backup()
        except ValidationError:
            log_event(request, "backup.failed", 400)
            raise
        try:
            return FileResponse(
                stream,
                as_attachment=True,
                filename=filename,
                content_type=content_type,
            )
        except Exception:
            stream.close()
            raise

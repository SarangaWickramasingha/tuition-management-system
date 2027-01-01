from django.db import connection
from django.http import JsonResponse
from django.views.decorators.http import require_GET

from tuition.observability import log_event


@require_GET
def health_check(request):
    try:
        connection.ensure_connection()
    except Exception:
        log_event(request, "health.unavailable", 503)
        return JsonResponse({"status": "unavailable"}, status=503)
    return JsonResponse({"status": "ok"})

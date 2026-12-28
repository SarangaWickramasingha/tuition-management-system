"""Request ID middleware and structured, secret-free event logging."""

import logging
from uuid import uuid4

logger = logging.getLogger("tuition.events")


def log_event(request, event, status):
    """Emit one operational event using only the four agreed structured fields."""
    try:
        match = getattr(request, "resolver_match", None)
        logger.info(
            "application_event",
            extra={
                "request_id": getattr(request, "request_id", None),
                "route_name": getattr(match, "url_name", None),
                "event_code": event,
                "http_status": status,
            },
        )
    except Exception:
        # Logging failures must never break application responses or leak error details.
        return None


def request_id_middleware(get_response):
    """Attach a fresh server-generated request ID to every request and response."""

    def handle(request):
        request.request_id = uuid4().hex
        response = get_response(request)
        response["X-Request-ID"] = request.request_id
        return response

    return handle

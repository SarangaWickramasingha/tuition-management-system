from django.contrib.auth import authenticate, login, logout
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from tuition.permissions import access_for


def _identity(user):
    return {"id": user.pk, "username": user.get_username(), **access_for(user)}


@ensure_csrf_cookie
@require_GET
def csrf_cookie(request):
    return JsonResponse({"detail": "CSRF cookie set", "csrfToken": get_token(request)})


# Apply the existing login check before DRF authentication, including anonymous requests.
@method_decorator(csrf_protect, name="dispatch")
class SessionLoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):
        user = authenticate(
            request,
            username=request.data.get("username", ""),
            password=request.data.get("password", ""),
        )
        if user is None:
            return Response({"detail": "Incorrect username or password."}, status=401)
        if not user.is_active:
            return Response({"detail": "This account is inactive."}, status=403)
        login(request, user)
        return Response({**_identity(user), "csrfToken": get_token(request)})


@csrf_protect
@require_POST
def session_logout(request):
    logout(request)
    return JsonResponse({}, status=200)


@require_GET
def session_user(request):
    if not request.user.is_authenticated:
        return JsonResponse({"detail": "Authentication required."}, status=401)
    return JsonResponse(_identity(request.user))

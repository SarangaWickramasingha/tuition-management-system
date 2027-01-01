from rest_framework.permissions import BasePermission

from tuition.models.account import TeacherAccount


ADMIN_PERMISSIONS = (
    "office", "classes.read", "settings", "reports.all", "audit.read", "statements.finalize",
)


def access_for(user):
    """Return the current capabilities and teacher scope for one account."""
    empty = {"permissions": [], "teacher_id": None}
    if not user.is_authenticated or not user.is_active:
        return empty
    if user.is_superuser:
        return {"permissions": list(ADMIN_PERMISSIONS), "teacher_id": None}

    groups = set(user.groups.values_list("name", flat=True))
    admin = "Administrators" in groups
    office = "Office" in groups
    teacher_id = TeacherAccount.objects.filter(user=user).values_list("teacher_id", flat=True).first()
    # Do not combine unrelated roles or fall back to a less privileged role.
    if sum((admin, office, teacher_id is not None)) != 1:
        return empty
    if admin and user.is_staff:
        return {"permissions": list(ADMIN_PERMISSIONS), "teacher_id": None}
    if office:
        return {"permissions": ["office", "classes.read"], "teacher_id": None}
    if teacher_id is not None:
        return {"permissions": ["classes.read", "reports.own"], "teacher_id": teacher_id}
    return empty


def allows(user, key):
    return key in access_for(user)["permissions"]


class OfficeAccess(BasePermission):
    def has_permission(self, request, view):
        return allows(request.user, "office")


class ClassAccess(BasePermission):
    """Linked teachers can read the scoped schedule. Office staff manage it."""

    def has_permission(self, request, view):
        permission = "classes.read" if view.action in {"list", "retrieve"} else "office"
        return allows(request.user, permission)


class SettingsAccess(BasePermission):
    def has_permission(self, request, view):
        return allows(request.user, "settings")


class FeeAccess(BasePermission):
    office_actions = {
        "list", "retrieve", "create", "update", "partial_update", "destroy",
        "tracker", "record_payment", "metadata",
    }

    def has_permission(self, request, view):
        if view.action == "teacher_summary":
            # The summary filters classes and payments by the linked teacher before aggregating.
            access = access_for(request.user)
            return "reports.all" in access["permissions"] or (
                "reports.own" in access["permissions"] and access["teacher_id"] is not None
            )
        return view.action in self.office_actions and allows(request.user, "office")

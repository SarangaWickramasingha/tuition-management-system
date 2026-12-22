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

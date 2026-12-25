from django.db.models import Case, IntegerField, Value, When

from tuition.models import Class
from tuition.permissions import access_for

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

WEEKDAY_ORDER = Case(
    *[When(day_of_week=day, then=Value(index)) for index, day in enumerate(WEEKDAYS)],
    default=Value(len(WEEKDAYS)),
    output_field=IntegerField(),
)


def scoped_classes(user, *, grade=None, day=None):
    """Return classes inside the caller's scope in stable weekday, start-time order."""
    access = access_for(user)
    if "classes.read" not in access["permissions"]:
        return Class.objects.none()

    queryset = Class.objects.select_related("teacher")
    if access["teacher_id"] is not None:
        queryset = queryset.filter(teacher_id=access["teacher_id"])
    if grade:
        queryset = queryset.filter(grade__iexact=grade)
    if day:
        queryset = queryset.filter(day_of_week__iexact=day)
    return queryset.order_by(WEEKDAY_ORDER, "time", "pk")

from decimal import Decimal

from django.db.models import Sum
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response


class Pages(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


def _validate_positive_int(query_params, key, default):
    raw = query_params.get(key, default)
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9 or int(raw) < 1:
        raise ValidationError({key: "Use a positive integer."})
    return int(raw)


def list_response(view, queryset, *, include_total=False):
    """Return an unpaged array by default, or opt-in page metadata when requested."""
    query_params = view.request.query_params
    if "page" not in query_params and "page_size" not in query_params:
        return Response(view.get_serializer(queryset, many=True).data)

    _validate_positive_int(query_params, "page", "1")
    page_size = _validate_positive_int(query_params, "page_size", "20")
    if page_size > Pages.max_page_size:
        raise ValidationError({"page_size": f"Maximum {Pages.max_page_size}."})

    pages = Pages()
    rows = pages.paginate_queryset(queryset, view.request, view=view)
    result = pages.get_paginated_response(view.get_serializer(rows, many=True).data)
    if include_total:
        total = queryset.aggregate(n=Sum("amount", default=Decimal("0.00")))["n"]
        result.data["total_amount"] = format(total, ".2f")
    return result

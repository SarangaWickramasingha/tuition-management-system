"""Finalized teacher payout statements."""

from django.conf import settings
from django.db import models


class Statement(models.Model):
    teacher = models.ForeignKey(
        "tuition.Teacher",
        on_delete=models.PROTECT,
        related_name="statements",
    )
    year = models.PositiveSmallIntegerField()
    month = models.PositiveSmallIntegerField()
    snapshot = models.JSONField()
    finalized_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="finalized_statements",
    )
    finalized_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("teacher", "year", "month"),
                name="unique_teacher_statement_period",
            ),
            models.CheckConstraint(
                condition=models.Q(month__gte=1, month__lte=12),
                name="statement_month_in_range",
            ),
            models.CheckConstraint(
                condition=models.Q(year__gte=2000, year__lte=2200),
                name="statement_year_in_range",
            ),
        ]
        ordering = ("-year", "-month", "teacher_id")

    def __str__(self):
        return f"Statement {self.teacher_id} - {self.month}/{self.year}"


class Adjustment(models.Model):
    statement = models.ForeignKey(
        Statement,
        on_delete=models.PROTECT,
        related_name="adjustments",
    )
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    reason = models.TextField()
    requester = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="statement_adjustments",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    request_key = models.CharField(max_length=64)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("statement", "request_key"),
                name="unique_statement_adjustment_request_key",
            ),
        ]
        ordering = ("created_at", "id")

    def __str__(self):
        return f"Adjustment {self.request_key} for statement {self.statement_id} ({self.amount})"

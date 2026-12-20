from django.db import models

from .class_model import Class
from .student import Student


class FeeRecord(models.Model):
    class Status(models.TextChoices):
        PAID = "Paid", "Paid"
        UNPAID = "Unpaid", "Unpaid"
    student = models.ForeignKey(Student, on_delete=models.PROTECT, related_name="fee_records")
    tuition_class = models.ForeignKey(Class, on_delete=models.PROTECT, related_name="fee_records")
    month = models.PositiveSmallIntegerField()
    year = models.PositiveSmallIntegerField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.UNPAID)
    paid_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("student", "tuition_class", "month", "year"), name="unique_student_class_billing_period"),
            models.CheckConstraint(condition=models.Q(amount__gte=0), name="fee_amount_nonnegative"),
            models.CheckConstraint(condition=models.Q(month__gte=1, month__lte=12), name="fee_month_in_range"),
            models.CheckConstraint(condition=models.Q(year__gte=2000, year__lte=2200), name="fee_year_in_range"),
        ]
        ordering = ("-year", "-month", "student__full_name")
    def __str__(self): return f"{self.student.student_id} - {self.month}/{self.year} ({self.status})"

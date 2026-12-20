from django.db import models

from .teacher import Teacher


class Class(models.Model):
    class_name = models.CharField(max_length=100)
    grade = models.CharField(max_length=50)
    day_of_week = models.CharField(max_length=12)
    time = models.TimeField()
    end_time = models.TimeField(null=True, blank=True)
    monthly_fee = models.DecimalField(max_digits=10, decimal_places=2)
    teacher = models.ForeignKey(Teacher, on_delete=models.PROTECT, related_name="classes")
    created_at = models.DateField(auto_now_add=True)
    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(monthly_fee__gte=0), name="class_monthly_fee_nonnegative")]
    def __str__(self): return f"{self.class_name} - Grade {self.grade}"

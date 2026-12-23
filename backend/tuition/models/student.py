from django.db import models
from django.db.models.functions import Lower

from .class_model import Class


class Student(models.Model):
    student_id = models.CharField(max_length=20, unique=True)
    full_name = models.CharField(max_length=120)
    grade = models.CharField(max_length=50)
    parent_phone = models.CharField(max_length=20)
    address = models.CharField(max_length=255, blank=True)
    joined_date = models.DateField(auto_now_add=True)
    classes = models.ManyToManyField(Class, related_name="students", blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                Lower("student_id"),
                name="unique_student_id_ci",
            ),
        ]

    def __str__(self):
        return f"{self.student_id} - {self.full_name}"

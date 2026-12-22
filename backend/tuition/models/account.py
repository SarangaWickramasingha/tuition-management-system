"""Links between login accounts and teachers."""

from django.conf import settings
from django.db import models


class TeacherAccount(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="teacher_account"
    )
    teacher = models.OneToOneField(
        "tuition.Teacher", on_delete=models.PROTECT, related_name="account_link"
    )

    def __str__(self):
        return f"{self.user.get_username()} – {self.teacher.name}"

from django.db import models


class Teacher(models.Model):
    name = models.CharField(max_length=100)
    subject = models.CharField(max_length=100)
    phone = models.CharField(max_length=20)
    email = models.EmailField(unique=True)
    joined_date = models.DateField(auto_now_add=True)
    def __str__(self): return f"{self.name} ({self.subject})"

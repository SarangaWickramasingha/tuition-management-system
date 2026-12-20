from django.contrib import admin
from .models import Class, FeeRecord, Student, Teacher
admin.site.register((Teacher, Class, Student, FeeRecord))

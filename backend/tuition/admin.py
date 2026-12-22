from django.contrib import admin

from .models import Class, FeeRecord, Student, Teacher
from .models.account import TeacherAccount

admin.site.register((Teacher, Class, Student, FeeRecord))


@admin.register(TeacherAccount)
class TeacherAccountAdmin(admin.ModelAdmin):
    list_display = ("user", "teacher")
    list_select_related = ("user", "teacher")
    search_fields = ("user__username", "teacher__name")

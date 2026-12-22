# Generated for the initial tuition register schema.
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [
        migrations.CreateModel(
            name="Teacher",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=100)),
                ("subject", models.CharField(max_length=100)),
                ("phone", models.CharField(max_length=20)),
                ("email", models.EmailField(max_length=254, unique=True)),
            ],
        ),
        migrations.CreateModel(
            name="Class",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("class_name", models.CharField(max_length=100)),
                ("grade", models.CharField(max_length=50)),
                ("day_of_week", models.CharField(max_length=12)),
                ("time", models.TimeField()),
                ("monthly_fee", models.DecimalField(decimal_places=2, max_digits=10)),
                ("teacher", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="classes", to="tuition.teacher")),
            ],
        ),
        migrations.CreateModel(
            name="Student",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("student_id", models.CharField(max_length=20, unique=True)),
                ("full_name", models.CharField(max_length=120)),
                ("grade", models.CharField(max_length=50)),
                ("parent_phone", models.CharField(max_length=20)),
                ("joined_date", models.DateField(auto_now_add=True)),
                ("classes", models.ManyToManyField(blank=True, related_name="students", to="tuition.class")),
            ],
        ),
        migrations.CreateModel(
            name="FeeRecord",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("month", models.PositiveSmallIntegerField()),
                ("year", models.PositiveSmallIntegerField()),
                ("amount", models.DecimalField(decimal_places=2, max_digits=10)),
                ("status", models.CharField(choices=[("Paid", "Paid"), ("Unpaid", "Unpaid")], default="Unpaid", max_length=10)),
                ("paid_date", models.DateField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("student", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="fee_records", to="tuition.student")),
                ("tuition_class", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="fee_records", to="tuition.class")),
            ],
            options={"ordering": ("-year", "-month", "student__full_name")},
        ),
        migrations.AddConstraint(
            model_name="feerecord",
            constraint=models.UniqueConstraint(fields=("student", "tuition_class", "month", "year"), name="unique_student_class_billing_period"),
        ),
    ]

from decimal import Decimal
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("tuition", "0003_enrollment_dates_class_schedule")]

    operations = [
        migrations.CreateModel(
            name="SystemSettings",
            fields=[
                ("id", models.PositiveSmallIntegerField(default=1, editable=False, primary_key=True, serialize=False)),
                ("institute_name", models.CharField(default="APT Tuition", max_length=150)),
                ("phone", models.CharField(blank=True, max_length=20)),
                ("address", models.CharField(blank=True, max_length=255)),
                ("commission_percentage", models.DecimalField(decimal_places=2, default=Decimal("5.00"), max_digits=5)),
                ("currency", models.CharField(default="LKR", max_length=8)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
        ),
        migrations.AddConstraint(
            model_name="systemsettings",
            constraint=models.CheckConstraint(condition=models.Q(commission_percentage__gte=0, commission_percentage__lte=100), name="settings_commission_range"),
        ),
    ]

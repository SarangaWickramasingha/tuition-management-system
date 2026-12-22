from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("tuition", "0001_initial")]
    operations = [
        migrations.AddConstraint(
            model_name="class",
            constraint=models.CheckConstraint(condition=models.Q(monthly_fee__gte=0), name="class_monthly_fee_nonnegative"),
        ),
        migrations.AddConstraint(
            model_name="feerecord",
            constraint=models.CheckConstraint(condition=models.Q(amount__gte=0), name="fee_amount_nonnegative"),
        ),
        migrations.AddConstraint(
            model_name="feerecord",
            constraint=models.CheckConstraint(condition=models.Q(month__gte=1, month__lte=12), name="fee_month_in_range"),
        ),
        migrations.AddConstraint(
            model_name="feerecord",
            constraint=models.CheckConstraint(condition=models.Q(year__gte=2000, year__lte=2200), name="fee_year_in_range"),
        ),
    ]

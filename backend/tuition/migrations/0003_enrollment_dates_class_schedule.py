from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("tuition", "0002_production_data_constraints")]

    operations = [
        migrations.AddField(
            model_name="student",
            name="address",
            field=models.CharField(blank=True, default="", max_length=255),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name="class",
            name="end_time",
            field=models.TimeField(blank=True, null=True),
        ),
    ]

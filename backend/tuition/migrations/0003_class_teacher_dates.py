from django.db import migrations, models
from django.utils import timezone


class Migration(migrations.Migration):
    dependencies = [("tuition", "0002_production_data_constraints")]
    operations = [
        migrations.AddField(
            model_name="teacher",
            name="joined_date",
            field=models.DateField(auto_now_add=True, default=timezone.localdate),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name="class",
            name="created_at",
            field=models.DateField(auto_now_add=True, default=timezone.localdate),
            preserve_default=False,
        ),
    ]

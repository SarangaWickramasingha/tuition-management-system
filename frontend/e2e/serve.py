"""Local Playwright server. Never seed the developer's database or a remote database."""
import os
import secrets
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import django
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command


def main():
    password = os.environ.pop("E2E_OFFICE_PASSWORD")
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
    os.environ.update(
        DJANGO_SETTINGS_MODULE="config.settings",
        DJANGO_SECRET_KEY=secrets.token_urlsafe(48),
        DJANGO_DEBUG="true",
        DJANGO_ALLOWED_HOSTS="127.0.0.1",
        DJANGO_SECURE_COOKIES="false",
        DATABASE_URL="sqlite:///unused",
        REDIS_URL="",
    )
    with TemporaryDirectory(prefix="tuition-office-") as directory:
        settings.DATABASES = {"default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": Path(directory) / "office.sqlite3",
        }}
        settings.CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
        django.setup()
        from django.contrib.auth.models import Group

        call_command("migrate", interactive=False, verbosity=0)
        user = get_user_model().objects.create_user(username="office", password=password)
        user.groups.add(Group.objects.get_or_create(name="Office")[0])
        call_command("runserver", "127.0.0.1:8011", "--noreload")


if __name__ == "__main__":
    main()

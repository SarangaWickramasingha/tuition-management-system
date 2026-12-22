# tuition-management-system
Group M Project - Tuition Class Management. Members : B.M.H.U.M. Bandara, H.T.M. Senarathna, P.P.C. Fernando, W.A.O. Akalanka, W.A.S.S. Wickramasingha.

## Run locally on Windows

Start in the repository root. Use a local test database with fictional data.
Open PowerShell and run the following in the backend terminal.

```powershell
Set-Location backend
python -m venv venv
.\venv\Scripts\Activate.ps1
$env:DJANGO_DEBUG = "true"
$env:DJANGO_SECRET_KEY = python -c "import secrets; print(secrets.token_urlsafe(48))"
$env:DATABASE_URL = "sqlite:///db.sqlite3"
python -m pip install -r requirements.txt
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

Create the virtual environment and administrator only on the first run. Set the environment variables again when you open a new terminal. A new temporary key ends old sessions.

In a second PowerShell terminal at the repository root, start the frontend.

```powershell
Set-Location frontend
npm ci
npm run dev
```

Open the address printed by Vite and sign in with the local administrator. Vite proxies `/api` to Django at `127.0.0.1:8000`.

## Check your changes

- In the backend terminal, run `python manage.py check`, `python manage.py makemigrations --check --dry-run` and `python manage.py test tuition`.
- In the frontend terminal, run `npm run test:unit` and `npm run build`. See [browser test setup](frontend/e2e/README.md) for Playwright.

Keep the shared `mds/` folder beside `backend/` and `frontend/` in your local checkout. Git ignores the plans, environment files, database and generated dependencies.

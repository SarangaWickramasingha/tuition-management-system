# Browser tests

Activate the backend virtual environment with the project requirements installed.
In `frontend/`, run `npm ci`, `npx playwright install chromium`, then `npm run test:e2e`.

The office scenarios use a new SQLite database and a temporary office login.
Playwright starts Django on 127.0.0.1 port 8011 and Vite on port 5174.
Both ports must be free. Each run exercises desktop and phone layouts.

Leave `E2E_BASE_URL` unset for this suite. If you normally specify a separate
server, set `E2E_ISOLATED=1` to select the disposable servers explicitly.

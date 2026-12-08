# SNS Publisher

A personal publishing desk for NOTE and X that works through real browser windows. It uses no social media APIs.

**Status:** browser and session management work. Writing, scheduling and publishing posts are not built yet.

## Setup

Requires Node.js 22 or later and a desktop session, because you log in through a visible browser window.

```bash
npm install
npm run browser:install   # downloads Playwright's Chromium
npm run dev               # web app and worker together
```

Open http://127.0.0.1:3000, then for each platform:

1. Choose **Open login page** and log in by hand in the window that opens.
2. Choose **Check session**. The badge should change to "Logged in".
3. Choose **Close browser**. The login is kept in the profile.

When a session expires, the dashboard asks you to log in again.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the web app and the worker for development |
| `npm run build`, then `npm start` | Runs the production build and the worker |
| `npm run worker` | Runs only the worker |
| `npm test` | Runs the tests in real Chromium, against a local fake site |
| `npm run typecheck`, `npm run lint` | Static checks |

## Settings

Set these as environment variables when you start the app.

| Variable | Default | Meaning |
| --- | --- | --- |
| `SESSION_CHECK_INTERVAL_HOURS` | `12` | How often logged-in sessions are re-checked. `0` turns this off. |
| `BROWSER_CHANNEL` | `chromium` | `chrome` uses the installed Google Chrome. |
| `BROWSER_SANDBOX` | on | `false` turns off Chromium's sandbox. Only for systems where it cannot start. |

## Your data

- `browser-profiles/` holds your login sessions. **Treat it like a password**: anyone who can read it can act as you. Do not copy, sync or commit it.
- `data/` holds the database and failure screenshots.

Both are ignored by git. To forget a login, stop the app and delete that platform's folder in `browser-profiles/`.

See [docs/architecture.md](docs/architecture.md) for how it works.

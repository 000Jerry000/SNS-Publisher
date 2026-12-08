# SNS Publisher

A personal publishing desk that works through real browser pages. It uses no social media APIs.

- **NOTE:** logs in, writes, publishes and confirms articles by itself, in a background browser.
- **X:** opens a window in which you log in and post by hand. X refuses automated background browsers.

## Setup

Requires Node.js 22 or later. A desktop session is needed only for the windows you use by hand.

```bash
npm install
npm run browser:install   # downloads Playwright's Chromium
npm run dev               # web app and worker together
```

Open http://127.0.0.1:3000.

## Publishing to NOTE

1. In the NOTE card, enter your login, your password and your NOTE ID, then choose **Save and log in**.
2. Write an article and choose **Save draft**.
3. Choose **Publish now**, or pick a time and choose **Schedule**. The app must be running at that time. An article more than an hour late is not published.

| Status | Meaning |
| --- | --- |
| Published | The app opened the public page, logged out, and found the article. |
| Failed | The article did not go out. An unfinished draft may be left on NOTE. |
| Not confirmed | The article may be public. Look on NOTE, then choose **Check again** or **It is not public**. |

Articles are plain text. Images, headings, tags and paid articles are not supported. A line that is only a link may stop publishing, because NOTE can turn it into a preview.

If NOTE asks for a CAPTCHA or a verification code, automatic login stops. Choose **Log in by hand** once; the app then continues with that session. After a refused login it does not try again until you ask it to, so that your account is not locked.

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
- `data/` holds the database, with your encrypted NOTE login, and failure screenshots.
- `~/.config/sns-publisher/credential-key.pem` is the key to that login. Anyone with both this file and `data/` can read your password.

The first two are ignored by git. To forget a login, stop the app and delete that platform's folder in `browser-profiles/`.

See [docs/architecture.md](docs/architecture.md) for how it works.

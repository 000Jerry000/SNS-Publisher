# Architecture

## Processes

```
Browser UI ──HTTP──> Next.js server ──┐
                     (127.0.0.1)      ├── SQLite (data/)
                     Worker process ──┘
                       ├── Scheduler, PostManager, PublicationHistory
                       ├── NoteBrowserPublisher
                       ├── SessionManager
                       └── BrowserManager ──> Chromium ──> browser-profiles/{note,x}
```

The web server and the worker share nothing but the database. The web server adds a row to `commands`; the worker runs it and writes the result to `sessions`, `execution_logs` and `notifications`. Posts work the same way: the web server marks one as scheduled, and the worker takes it when it is due. The web server never loads Playwright and never opens a profile, and an ESLint rule keeps it that way.

SQLite is enough because there is one user and one machine.

## Directories

```
src/
  app/                      Pages and API routes
  components/               UI
  shared/                   Types that every process may use, including API responses
  platforms/                URLs and login detection for NOTE and X
  server/                   Config, database, request guard
  worker/                   Worker process: command loop, start and stop
  modules/
    browser-manager/        Implemented
    session-manager/        Implemented
    post-manager/           Implemented
    publication-history/    Implemented
    scheduler/              Implemented
    note-browser-publisher/ Implemented
    x-manual-publisher/     Contract only
tests/
```

Modules receive what they need through their constructors. Only `worker/index.ts` connects them.

## Modules

| Module | Responsibility |
| --- | --- |
| BrowserManager | Starts and closes browsers, owns the profiles, takes failure screenshots |
| SessionManager | Decides whether a session is valid, logs in with saved credentials, asks the user when it cannot |
| PostManager | Stores posts and their status |
| Scheduler | Decides which posts are due |
| NoteBrowserPublisher | Publishes to NOTE and verifies the result |
| XManualPublisher | Prepares a post for X and records the link the user gives |
| PublicationHistory | Keeps every attempt and its proof |

## Rules the code enforces

**One owner per profile.** Operations on a profile queue up inside the worker. Between processes, BrowserManager holds a lock for as long as the browser runs. The operating system releases it if the process dies, so there are no stale lock files. A second worker refuses to start.

**X is never scripted.** X answered the headless browser with 403 on its login page (December 2026). Getting past that would mean disguising the browser. X therefore has `scriptable: false`, and `BrowserManager.withPage` refuses it. The app can only open a URL in a window, and look at cookie names and expiry dates in the local profile.

**Only the worker can read a saved password.** The web server encrypts it with a public key and has no way to decrypt it. The private key is in `~/.config/sns-publisher/`, outside the project. No API returns the login or password, and Playwright errors from the login form are replaced because they repeat the typed text. This does not protect against another program running as the same user.

**One login attempt.** A refused login pauses automatic login until the user acts, because repeated attempts can lock an account.

**A click is not proof.** A post becomes `published` only after its public page was loaded in a browser without the login and showed the title. Before the last click, a problem means `failed`. After it, a problem means `needs_verification`, and so does a crash while publishing. Such a post is never sent again unless the user says it is not public.

**Cookie values stay in the profile.** BrowserManager returns cookie names and expiry dates, never values. The browser's own password saving is turned off. Profile folders are readable by the current user only.

**No guessing about sessions.** A check that meets an outage, a CAPTCHA or an unknown page keeps the previous status and reports why. The app does not hide that it is automated, and does not try to get past CAPTCHA, MFA or bot detection.

**Local requests only.** The server listens on 127.0.0.1, and the API refuses requests that other websites send.

## How a login is detected

| Platform | Method | Limits |
| --- | --- | --- |
| NOTE | Loads `/settings/account` and watches for a redirect to `/login` | Takes a few seconds. Cookies do not work here, because anonymous visitors get a session cookie too. |
| X | Looks for an unexpired `auth_token` cookie in the profile, without contacting X | Cannot notice that X ended the session on its side until the user next opens X in the window. |

A session goes to `expired` if it was confirmed before, and to `logged_out` if it never was.

## Known limits

- Playwright starts Chromium with a fixed encryption key instead of the system keyring, so file permissions are what protects the cookies on disk. Full-disk encryption is a good idea.
- A site may refuse logins in an automated browser. The app does not work around that.
- NOTE's login page uses invisible reCAPTCHA, which may refuse an automated login.
- NOTE's editor could not be inspected without an account. The selectors in `note-browser-publisher/` come from general knowledge of the editor and have not been tested on the real site.
- NOTE's terms could not be retrieved during development, so whether they allow automated posting is unconfirmed. See https://note.com/terms.

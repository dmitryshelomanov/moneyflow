# MoneyFlow

Personal money tracker: Telegram bot (text / receipt photo / bank history screenshot) → RouterAI → SQLite → web dashboard.

## Screenshots

Demo DB only (fictional amounts and merchants, no personal data).

<p align="center">
  <img src="docs/screenshots/dashboard.png" width="32%" alt="Dashboard" />
  <img src="docs/screenshots/transactions.png" width="32%" alt="Transactions" />
  <img src="docs/screenshots/categories.png" width="32%" alt="Categories" />
</p>

## Stack

- `apps/api` — Hono + Drizzle + SQLite + grammY
- `apps/web` — React + Vite + Tailwind + Recharts
- `packages/shared` — Zod schemas

## Self-host (VPS)

One-liner on Debian/Ubuntu. The script installs Docker if needed, writes the app files, pulls `ghcr.io/dmitryshelomanov/moneyflow`, and starts the app plus Caddy. Root is not required when Docker already works for your user.

```bash
bash <(curl -Ls https://raw.githubusercontent.com/dmitryshelomanov/moneyflow/main/deploy/install.sh)
```

Read the script before running it. The GHCR package must be **public** or `docker pull` will fail. Deploy layout and file roles: [`deploy/README.md`](deploy/README.md).

### What you need

- Debian or Ubuntu
- Docker for your user, or a way to install it:
  - root or passwordless `sudo` installs system Docker and listens on **80** and **443**
  - without root, rootless Docker is installed when `newuidmap` and `/etc/subuid` / `/etc/subgid` already exist; Caddy is published on **8080** and **8443**
- Those ports open (firewall / security group)
- Optional: [Telegram bot token](https://t.me/BotFather), your numeric Telegram user id, [RouterAI](https://routerai.ru/) key
- For HTTPS: your own TLS files (see below). The installer does **not** issue certificates.

The script prompts for domain (or IP), bot token, allowed Telegram ids, RouterAI key. `ACCESS_KEY` and `SESSION_SECRET` are generated unless you set them.

Files go to `/opt/moneyflow` when that directory exists and is writable, or can be created. Otherwise they go to `$HOME/moneyflow`. Set `INSTALL_DIR` to override. Root is used only to install system Docker and to create `/opt/moneyflow`; `sudo` is never prompted for a password.

After install with a domain, attach that hostname to the bot in BotFather if you want **web** Telegram login. The bot in chat works without a domain.

### Certificates

Put them here yourself (Let’s Encrypt via certbot, Cloudflare origin cert, whatever you use):

```text
/opt/moneyflow/certs/fullchain.pem
/opt/moneyflow/certs/privkey.pem
```

Symlinks to `/etc/letsencrypt/live/<domain>/` work. If these files are missing, Caddy listens on **:80 only** (host port **8080** for a rootless install). After you drop the files in, run `install.sh update` in the install directory to enable HTTPS.

Bare IP → HTTP only, no Telegram web OAuth.

### What lives where

The image is only the app. Secrets, the database, and TLS files stay on the host:

| Path                    | Contents                                            |
| ----------------------- | --------------------------------------------------- |
| `/opt/moneyflow/.env`   | tokens, `ACCESS_KEY`, `SESSION_SECRET`              |
| `/opt/moneyflow/data/`  | SQLite (`moneyflow.db`)                             |
| `/opt/moneyflow/certs/` | `fullchain.pem` + `privkey.pem` (you provide these) |

Dashboard URL is printed at the end: `https://<domain>/k/<ACCESS_KEY>/` (or `http://<ip>/k/<ACCESS_KEY>/`). A rootless install adds port **8443** or **8080**. The same files live under `$HOME/moneyflow` when `/opt/moneyflow` is not used.

### Later

```bash
/opt/moneyflow/install.sh update
/opt/moneyflow/install.sh reconfigure
/opt/moneyflow/install.sh uninstall          # stop containers, keep SQLite and certs
/opt/moneyflow/install.sh uninstall --purge  # also delete the install directory
```

Use `$HOME/moneyflow/install.sh` instead when the app was installed in the home directory.

Pin a release with `GITHUB_REF=v0.1.0`. App updates: [Update a VPS](#update-a-vps). SQLite dump/restore from the laptop still uses `env.prod`.

## Quick start

```bash
cp .env.example .env
# fill ACCESS_KEY, SESSION_SECRET; for the bot — TELEGRAM_BOT_TOKEN, ALLOWED_TELEGRAM_IDS
# for AI — ROUTERAI_API_KEY

npm install
npm run build -w @moneyflow/shared
npm run dev:api
npm run dev:web
```

Open: `http://localhost:5173/k/<ACCESS_KEY>/`

In development (without Telegram OAuth setup) use the **Sign in (dev)** button.

`WEB_ORIGIN` is used in the bot `/start` greeting as the web link. On a VPS set it to your public URL, e.g. `https://money.example.com`.

## Optional pre-commit guard

To block accidental commits of `.db` files and secrets:

```bash
npm run hook:install
```

The hook checks staged files/diff and rejects commits containing:

- database files (`*.db`, `*.sqlite`)
- sensitive env files (`env.prod`, `.env*`, except examples)
- likely secrets in added lines (tokens/keys/password-like assignments)

## Auth

Two layers: hidden URL + Telegram login (whitelist).

```text
  Browser
     │
     ▼
  /k/<ACCESS_KEY>/          ← wrong/missing key = 404 (site “does not exist”)
     │
     ▼
  Login page
     │
     ├─ Production: Telegram OAuth button
     │     → POST /auth/telegram
     │     → hash check with bot token
     │     → id ∈ ALLOWED_TELEGRAM_IDS
     │
     └─ Development: “Sign in (dev)” button
           → POST /auth/dev-login
           → id from whitelist (or 1)
     │
     ▼
  Cookie mf_session (HttpOnly, 30 days, HMAC via SESSION_SECRET)
     │
     ▼
  Dashboard / API — every request needs the cookie
     missing cookie / foreign id → 401
```

| Step         | What happens                                                            |
| ------------ | ----------------------------------------------------------------------- |
| 1. URL       | `ACCESS_KEY` must be in the path. One shared key for the whole project. |
| 2. Login     | Telegram proves identity (or dev-login locally).                        |
| 3. Whitelist | Only `user_id`s from `ALLOWED_TELEGRAM_IDS` can enter.                  |
| 4. Session   | Server sets a signed `mf_session` cookie.                               |
| 5. API       | No valid cookie → no data. Logout clears the cookie.                    |

The bot uses the same whitelist: outsiders get “Access denied”.

For Telegram Login on the web, production derives the numeric bot id from `TELEGRAM_BOT_TOKEN` (or `TELEGRAM_BOT_ID`). Attach your domain to login in [BotFather](https://t.me/BotFather). Local Vite still uses `VITE_TELEGRAM_BOT_ID`.

## API

Base prefix:

```text
/k/<ACCESS_KEY>/api/...
```

Almost every route (except login / me / logout) requires the `mf_session` cookie.

### Ops

| Method | Path      | Description                        |
| ------ | --------- | ---------------------------------- |
| `GET`  | `/health` | Healthcheck **without** access key |

### Auth

| Method | Path                  | Auth            | Description                               |
| ------ | --------------------- | --------------- | ----------------------------------------- |
| `POST` | `/api/auth/telegram`  | —               | Sign in via Telegram OAuth payload        |
| `POST` | `/api/auth/dev-login` | —               | Dev sign-in (`NODE_ENV=development` only) |
| `POST` | `/api/auth/logout`    | —               | Clear cookie                              |
| `GET`  | `/api/auth/me`        | cookie optional | Current user or `null`                    |

### Settings

| Method  | Path            | Description                                   |
| ------- | --------------- | --------------------------------------------- |
| `GET`   | `/api/settings` | Currency, opening balance, prompt, AI model   |
| `PATCH` | `/api/settings` | Update settings (incl. Telegram ID whitelist) |

### Categories

| Method   | Path                  | Description         |
| -------- | --------------------- | ------------------- |
| `GET`    | `/api/categories`     | List all categories |
| `POST`   | `/api/categories`     | Create              |
| `PATCH`  | `/api/categories/:id` | Update              |
| `DELETE` | `/api/categories/:id` | Delete              |

### Transactions

| Method   | Path                    | Description        |
| -------- | ----------------------- | ------------------ |
| `GET`    | `/api/transactions`     | Paginated list     |
| `GET`    | `/api/transactions/:id` | Single transaction |
| `POST`   | `/api/transactions`     | Create manually    |
| `PATCH`  | `/api/transactions/:id` | Update             |
| `DELETE` | `/api/transactions/:id` | Delete             |

`GET /api/transactions` query params: `from`, `to`, `type`, `categoryId`, `q`, `limit`, `cursor`.  
Response shape: `{ items, nextCursor, hasMore }`.

### Stats

| Method | Path                                         | Description                                        |
| ------ | -------------------------------------------- | -------------------------------------------------- |
| `GET`  | `/api/stats/summary?from&to`                 | Balance, period income/expense, category breakdown |
| `GET`  | `/api/stats/timeseries?from&to&granularity=` | Series: `day` \| `week` \| `month`                 |

### AI parse

| Method | Path         | Description                                                                                                      |
| ------ | ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/parse` | Parse text and/or image. Body: `{ text?, imageBase64?, imageMime?, save? }`. `save: false` — JSON only, no write |

Route code: [`apps/api/src/routes/api.ts`](apps/api/src/routes/api.ts)

### Examples

```bash
KEY=your-access-key
BASE=http://localhost:3000/k/$KEY/api

# Dev login (stores cookie in jar)
curl -c cookies.txt -X POST "$BASE/auth/dev-login" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Dev"}'

# Summary
curl -b cookies.txt "$BASE/stats/summary"

# Quick entry via AI
curl -b cookies.txt -X POST "$BASE/parse" \
  -H 'Content-Type: application/json' \
  -d '{"text":"coffee 350"}'
```

## Env

| Variable               | Description                                                                       |
| ---------------------- | --------------------------------------------------------------------------------- |
| `ACCESS_KEY`           | Secret URL segment (see below)                                                    |
| `SESSION_SECRET`       | Cookie signing key (see below)                                                    |
| `TELEGRAM_BOT_TOKEN`   | Bot token (production also derives the numeric bot id from it)                    |
| `TELEGRAM_BOT_ID`      | Optional numeric bot id override for web OAuth                                    |
| `ALLOWED_TELEGRAM_IDS` | Comma-separated Telegram user id whitelist                                        |
| `ROUTERAI_API_KEY`     | [RouterAI](https://routerai.ru/) key                                              |
| `ROUTERAI_MODEL`       | Vision-capable model, e.g. `openai/gpt-4o`                                        |
| `DATABASE_PATH`        | SQLite path                                                                       |
| `PORT`                 | API port                                                                          |
| `WEB_ORIGIN`           | CORS origin + bot link (dev: `http://localhost:5173`, VPS: `https://your.domain`) |
| `VITE_TELEGRAM_BOT_ID` | Dev-only bot id for Vite; production uses `TELEGRAM_BOT_ID` / token               |

### What `ACCESS_KEY` and `SESSION_SECRET` do

**`ACCESS_KEY`** — an “invisible door” in the URL.

- The app only opens at  
  `http://x.x.x.x/k/<ACCESS_KEY>/` (or a domain once you have one)  
  (local: `http://localhost:5173/k/<ACCESS_KEY>/`).
- The API lives under the same prefix: `/k/<ACCESS_KEY>/api/...`.
- Wrong key → `404`. Someone who only knows the host never sees the site.
- Not a full password — URL obscurity. Together with the Telegram whitelist this is enough for a personal project.
- In production use a long random string (16+ chars) and don’t share the link.

**`SESSION_SECRET`** — secret used to sign the cookie after login.

- After Telegram login (or dev-login) the server sets an HttpOnly `mf_session` cookie.
- The cookie is HMAC-signed with this secret: forging a session without it is not possible.
- Changing `SESSION_SECRET` invalidates all current sessions (users must sign in again).
- In production use another long random string, **different** from `ACCESS_KEY`.

Generate examples:

```bash
openssl rand -hex 16   # ACCESS_KEY
openssl rand -hex 32   # SESSION_SECRET
```

## Update a VPS

There is no git checkout on the server. Push to `main` (or a version tag) — CI publishes `ghcr.io/dmitryshelomanov/moneyflow`. Then, as the user who owns the install (root is not required when Docker already works):

```bash
/opt/moneyflow/install.sh update
```

That pulls the image, recreates `app` + Caddy, and checks `/health`. SQLite stays on the host (`/opt/moneyflow/data/moneyflow.db`, or `$HOME/moneyflow/data/moneyflow.db`); the container only mounts it. Schema is `CREATE TABLE IF NOT EXISTS` on boot. `.env`, certs, and the dashboard URL do not change. A home install is updated with `$HOME/moneyflow/install.sh update`.

Pin a tag: `GITHUB_REF=v0.1.0 /opt/moneyflow/install.sh update`.

Public URL: `https://<DOMAIN>/k/<ACCESS_KEY>/`  
Healthcheck: `https://<DOMAIN>/health`

### Database dump & restore

From the laptop, using `env.prod` / `DEPLOY_*` SSH settings. Online backups via `better-sqlite3` (safe while the app is running / under WAL).

```bash
cp deploy/env.prod.example env.prod
# fill DEPLOY_* (and keep the SSH key at .deploy-keys/moneyflow_deploy)

npm run db:dump
# or: ./scripts/dump-db.sh
```

- Downloads to `data/dumps/moneyflow-YYYYMMDD-HHMMSS.db`
- Keeps the newest `KEEP_DUMPS` files (default `14`); set `LOCAL_DUMP_DIR` to change the folder

**Restore** (replaces remote `data/moneyflow.db`):

```bash
npm run db:restore -- data/dumps/moneyflow-YYYYMMDD-HHMMSS.db
# or: ./scripts/restore-db.sh /path/to/moneyflow-….db
```

1. Asks for confirmation (`YES`), or skip with `FORCE_RESTORE=1`
2. Uploads the dump, backs up the current remote DB to `data/pre-restore-….db`
3. Stops `app`, removes leftover `moneyflow.db-wal` / `.db-shm`, swaps the database file, starts `app` again and waits for health

Dump/restore files under `data/` stay out of git (the pre-commit hook rejects `*.db`).

| Variable          | Example                         |
| ----------------- | ------------------------------- |
| `DEPLOY_HOST`     | Server IP                       |
| `DEPLOY_USER`     | `deploy`                        |
| `DEPLOY_PATH`     | `/opt/moneyflow`                |
| `DEPLOY_SSH_KEY`  | `.deploy-keys/moneyflow_deploy` |
| `DEPLOY_SSH_PORT` | `22` (or your SSH port)         |

### Auth without a domain

| Channel                  | Works on bare IP?                                |
| ------------------------ | ------------------------------------------------ |
| Telegram bot (chat)      | Yes                                              |
| Web Telegram OAuth login | No (needs hostname in BotFather + usually HTTPS) |
| Dev-login                | No in `NODE_ENV=production`                      |

Use the **bot** for auth on bare IP (cert may not match the IP hostname).

### Run without the installer

Local or a machine where you build the image yourself (`ACCESS_KEY` is runtime env, not a build-arg):

```bash
cp .env.example .env
# ACCESS_KEY, SESSION_SECRET, WEB_ORIGIN=https://your.domain, …
docker compose -f deploy/docker-compose.local.yml --project-directory . up -d --build
```

Production VPS uses [deploy/docker-compose.yml](deploy/docker-compose.yml) via [deploy/install.sh](deploy/install.sh) (pull from GHCR, no local build).

Manual start without Docker:

```bash
npm install
npm run build
NODE_ENV=production npm start
```

The bot starts polling in the same process as the API.

## MVP features

- Parse text, receipts, and bank history screenshots (photos are not stored; list → N transactions, receipt → one)
- Categories with a Lucide icon and an optional prompt
- Global categorization prompt in settings
- Balance = opening + income − expenses
- Income/expense charts and spend structure
- Transaction filters by date / type / category

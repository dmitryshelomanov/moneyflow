# Deploy

All VPS / Docker / remote-ops config lives here. App source stays in `apps/`; the image is built from the repo-root [`Dockerfile`](../Dockerfile).

## Layout

| File                                                   | Role                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| [`install.sh`](install.sh)                             | Public VPS installer / updater (also copied into `/opt/moneyflow`)                 |
| [`docker-compose.yml`](docker-compose.yml)             | Production stack on the VPS: pull `ghcr.io/.../moneyflow`, Caddy ports from `.env` |
| [`docker-compose.local.yml`](docker-compose.local.yml) | Local stack: build image from the monorepo                                         |
| [`Caddyfile`](Caddyfile)                               | HTTPS + HTTP reverse proxy to `app:3000`                                           |
| [`Caddyfile.http`](Caddyfile.http)                     | HTTP-only (IP install or missing certs)                                            |
| [`env.prod.example`](env.prod.example)                 | Laptop template for SSH dump/restore (`DEPLOY_*`)                                  |

Root [`install.sh`](../install.sh) is a thin stub that runs this installer (keeps the old curl URL working).

## VPS flow

1. CI on `main` / tags builds and pushes the image to GHCR.
2. On the server: `bash <(curl -Ls …/deploy/install.sh)` (or the root stub).
3. Installer downloads `docker-compose.yml` + the right Caddyfile into `INSTALL_DIR`, writes `.env`, then `docker compose pull && up`.
4. Later: `$INSTALL_DIR/install.sh update`.

Host layout (not in git): `.env`, `data/`, `certs/`, plus the fetched compose + Caddyfile + `install.sh`.

## Local Docker (build yourself)

From the **repo root**:

```bash
cp .env.example .env   # fill secrets
docker compose -f deploy/docker-compose.local.yml --project-directory . up -d --build
```

`.env`, `./data`, and `./certs` stay at the repo root; Caddy uses [`Caddyfile`](Caddyfile).

## Laptop dump / restore

```bash
cp deploy/env.prod.example env.prod
# fill DEPLOY_*
npm run db:dump
npm run db:restore -- data/dumps/moneyflow-….db
```

See the main [README](../README.md) for certs, ports, and auth details.

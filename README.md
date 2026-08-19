# Grokipedia Speedrun

A Wikipedia-speedrun-style game built on top of [Grokipedia](https://grokipedia.com).
Start on one article and reach a target article using only in-article links.
Play solo against the clock, take the daily challenge, or race in realtime
multiplayer lobbies.

## Tech stack

| Layer    | Choice                                              |
| -------- | --------------------------------------------------- |
| Backend  | Go 1.22, chi, PostgreSQL, Redis, WebSockets         |
| Frontend | Next.js 14 (React 18 + TypeScript, TailwindCSS)     |
| Infra    | Docker + docker-compose, Postgres 15, Redis 7       |

## Quick start (docker-compose)

```bash
cp infra/env/.env.example infra/env/.env   # optional, local non-Docker runs
docker compose up --build
```

Services:

- Frontend: http://localhost:3000
- Backend API: http://localhost:8080
- Postgres: localhost:5432 (db `grokipedia`, user `grok`, password `grokpassword`)
- Redis: localhost:6379

The frontend talks to the backend over the internal Docker hostname `backend`
(`NEXT_PUBLIC_BACKEND_URL=http://backend:8080`). WebSockets reuse the same base
URL (`ws://backend:8080/ws/lobbies/:id`).

## Running without Docker

1. Start Postgres + Redis:

   ```bash
   docker compose up postgres redis
   ```

2. Backend:

   ```bash
   cd backend
   cp ../infra/env/.env.example ../infra/env/.env
   go run ./cmd/api
   ```

3. Frontend:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

Open http://localhost:3000.

## Environment variables

Backend (`backend/pkg/config/config.go`):

| Variable               | Default                          | Description                          |
| ---------------------- | -------------------------------- | ------------------------------------ |
| `PORT`                 | `8080`                           | HTTP port for the API                |
| `GROKIPEDIA_BASE_URL`  | `https://grokipedia.com`         | Upstream Grokipedia base URL         |
| `DATABASE_URL`         | _(empty)_                        | Postgres connection string           |
| `REDIS_ADDR`           | _(empty)_                        | Redis address                        |
| `ALLOWED_ORIGINS`      | `http://localhost:3000,...`      | Comma-separated CORS origins         |
| `ADMIN_METRICS_TOKEN`  | _(empty)_                        | Optional token for `/admin/metrics`  |

Frontend:

| Variable                     | Description                          |
| ---------------------------- | ------------------------------------ |
| `NEXT_PUBLIC_BACKEND_URL`    | HTTP base URL for the backend        |
| `NEXT_PUBLIC_BACKEND_WS_URL` | Optional explicit WebSocket base URL |

## Database & migrations

Postgres is initialized from `infra/db/init.sql` when started via docker-compose.
The Go backend also runs application migrations automatically on startup
(see `backend/internal/db/migrations`).

## Auth & sessions

Authentication uses opaque session tokens stored in the `sessions` table. Tokens
are issued on signup/login, stored in an HTTP-only cookie, and loaded by
middleware on protected endpoints.

## Project structure

```
backend/    Go API, game logic, scraping, realtime hub
  cmd/api/        entrypoint
  internal/       api, auth, content, db, game, realtime, scraper
  pkg/            config, logger
frontend/   Next.js app (search, article viewer, solo/multi game, lobbies)
infra/      docker-compose, DB init, env examples
struct/     design and architecture docs
design-insp/  visual inspiration references
```

## Development

```bash
# Backend
cd backend
go build ./...
go vet ./...
go test ./...                 # unit tests (no network)
go test -tags=live ./...      # live probes against grokipedia.com

# Frontend
cd frontend
npm run lint
npm run build
```

## Notes

- The game depends on the live `grokipedia.com` API for article content and
  search. The scraper prefers the JSON page-preview API and falls back to HTML
  parsing, then a headless browser (chromedp) as a last resort.
- The headless fallback requires Chrome/Chromium installed on the host.

## License

MIT — see [LICENSE](LICENSE).

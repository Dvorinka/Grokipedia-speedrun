# Grokipedia Speedrun – Project Structure & Timeline

## 1. Vision & Core Idea

Create a **Wikipedia-speedrun-style game** on top of **Grokipedia** (the Grok AI knowledge wiki):

- **Goal of a run**: Start from a source article and reach a target article **only by clicking in-article links**.
- **Game modes**:
  - Single-player: fastest time / fewest clicks.
  - Online multiplayer: players join a lobby, ready up, and race on the same start/target pair in real time.
- **Platform**: Web app with modern, Grokipedia-inspired UI using **shadcn/ui**.
- **Content source**: Scrape/call Grokipedia (using `page.html`, `search.html` as structure references) and cache core data in PostgreSQL. Redis for fast and reliable caching of articles and links. Docker for easy composing, updating and running.

Rules are based on `struct/rules.md` and classic Wikipedia speedruns:

- **No browser find** (`Ctrl+F`, `Ctrl+G`).
- **No back button / history** to undo a page choice.
- Only links in the **main article content** count as valid moves.

---

## 2. Functional Requirements

### 2.1 Core Gameplay
- **Random / configured start & target** Grokipedia articles.
- **Run tracking**:
  - Sequence of pages visited.
  - Number of clicks.
  - Total time (start → finish).
- **Rule enforcement**:
  - Disallow going “back” via app controls.
  - Only allow navigation by clicking registered in-article links.
  - Optionally: enforce max time / max moves.

### 2.2 Multiplayer & Lobbies
- Create public / private **lobbies**.
- Join via **lobby ID** or invite link.
- Lobby owner sets **start/target selection mode** (random / curated / specific).
- **Ready system** per player; owner starts game when everyone is ready.
- Real-time **race state** via WebSockets:
  - Lobby status updates (join/leave/ready).
  - Game start countdown.
  - Each player’s current article, clicks, and finish time.
- **Results screen** with standings, stats, and replay path.

### 2.3 Accounts & Profiles
- User registration & login.
- Persistent **username** and optional avatar.
- Authenticated sessions (JWT or session cookies).
- Profile stats:
  - Total runs / wins / finishes.
  - Best times and shortest paths.
  - ELO-style rating for ranked lobbies (future).

### 2.4 Grokipedia Integration & Scraping
- Fetch Grokipedia **search results** (modeled from `struct/search.html`).
- Fetch Grokipedia **article pages** (modeled from `struct/page.html`).
- Parse DOM to extract:
  - Article ID / canonical URL.
  - Title, subtitle, summary.
  - Main content blocks.
  - Outgoing article links (for valid navigation graph).
- Cache articles, links, and metadata in PostgreSQL.
- Background jobs to **refresh popular content** and clear stale data.

### 2.5 UX & Visual Design
- Visual style inspired by `/design-insp` images and **Grokipedia** itself.
- Use **shadcn/ui** components (buttons, dialogs, toasts, tables, etc.).
- Mobile-first but optimized for desktop play.
- Smooth transitions between lobby → countdown → game → results.

---

## 3. Tech Stack

### 3.1 Backend (Go)
- Language: **Go** (recent stable version).
- HTTP framework: lightweight router (e.g., chi / net/http with middleware).
- Real-time: **WebSockets** for lobby and in-game updates.
- DB: **PostgreSQL** (via `database/sql` + driver or `pgx`).
- Migrations: `golang-migrate` or similar (invoked via CLI / Docker).
- Auth: JWT-based or session-cookie auth with secure password hashing.

### 3.2 Frontend (TS/TSX)
- Framework: **React + TypeScript**, likely via **Next.js** or Vite.
- Styling: **TailwindCSS + shadcn/ui**.
- State management: React Query / SWR for server state + lightweight local state.
- WebSocket client for real-time game/lobby updates.

### 3.3 Infra & Tooling
- **Docker** + `docker-compose` for Postgres and services.
- `.env` config for DB URL, JWT secret, etc.
- Makefile or simple task runner for common commands (run, test, migrate).
- CI (optional): lint, test, build.

---

## 4. High-Level Architecture

### 4.1 Overview

```text
[Browser: React/TS + shadcn/ui]
        |
        |  HTTPS (REST + WebSockets)
        v
[Go Backend]
  - Auth & Users
  - Lobby & Game Service
  - Scraper / Content Service
        |
        |  SQL (pgx)
        v
[PostgreSQL]
  - users, lobbies, games, articles, links, stats

[Grokipedia]
  ^
  |  HTTPS requests (scraper)
  |
[Scraper module in Go]
```

### 4.2 Backend Modules
- **Auth Service**: signup, login, session validation.
- **User Service**: profiles, stats.
- **Lobby Service**: create/join/leave lobbies, ready state, configuration.
- **Game Service**:
  - Generate start/target.
  - Track in-game events and enforce rules.
  - Persist run results.
- **Scraper/Content Service**:
  - Search Grokipedia.
  - Fetch & parse article pages.
  - Maintain article/link cache.
- **Realtime Hub**:
  - WebSocket hub per lobby.
  - Broadcast lobby + game events to participants.

### 4.3 Frontend Structure
- **App shell**: layout, navigation, theme.
- **Pages/Routes**:
  - Landing page.
  - Auth pages (login/sign-up).
  - Dashboard / home.
  - Lobby browser & lobby detail page.
  - Game play view (article frame + HUD).
  - Results / history / profile.
- **Shared UI**: buttons, modals, toasts, tables (from shadcn/ui), plus custom components.

---

## 5. Data Model (PostgreSQL)

### 5.1 Core Tables

- **users**
  - `id` (PK, UUID)
  - `username` (unique)
  - `email` (unique)
  - `password_hash`
  - `created_at`, `updated_at`

- **sessions** (optional if using refresh tokens)
  - `id` (PK)
  - `user_id` (FK → users)
  - `token` / `refresh_token`
  - `expires_at`

- **articles**
  - `id` (PK, internal UUID)
  - `grok_id` or canonical slug
  - `title`
  - `url`
  - `summary`
  - `raw_html` (optional, or in separate storage)
  - `last_scraped_at`

- **article_links**
  - `from_article_id` (FK → articles)
  - `to_article_id` (FK → articles)
  - `position` / `context` (optional)

- **lobbies**
  - `id` (PK, UUID)
  - `owner_user_id` (FK → users)
  - `code` / `join_token` (for invitations)
  - `is_private`
  - `status` (`open`, `in_game`, `finished`)
  - `mode` (`time`, `clicks`, `mixed`)
  - `created_at`

- **lobby_members**
  - `lobby_id` (FK → lobbies)
  - `user_id` (FK → users)
  - `role` (`owner`, `player`)
  - `ready` (bool)
  - `joined_at`, `left_at`

- **games**
  - `id` (PK)
  - `lobby_id` (nullable if solo run)
  - `start_article_id` (FK → articles)
  - `target_article_id` (FK → articles)
  - `status` (`pending`, `active`, `completed`)
  - `started_at`, `ended_at`

- **game_players**
  - `game_id` (FK → games)
  - `user_id` (FK → users)
  - `finished` (bool)
  - `finish_time_ms` (nullable)
  - `clicks`

- **game_paths** (optional, or JSON field in `game_players`)
  - `game_id`
  - `user_id`
  - `step_index`
  - `article_id`
  - `visited_at`

- **scrape_jobs**
  - `id`
  - `type` (`article`, `search_prefetch`, etc.)
  - `payload` (JSON)
  - `status` (`queued`, `running`, `done`, `error`)
  - `created_at`, `updated_at`

- **daily_challenges**
  - `id`
  - `challenge_date` (DATE, unique)
  - `start_article_slug`
  - `target_article_slug`
  - `created_at`

- **ranked_queue**
  - `user_id` (FK → users)
  - `enqueued_at`

---

## 6. API Surface (Draft)

### 6.1 Auth
- `POST /api/v1/auth/signup`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`

### 6.2 Users & Profiles
- `GET /api/v1/users/me`
- `GET /api/v1/users/me/stats`

### 6.3 Lobbies
- `POST /api/v1/lobbies` (create)
- `GET /api/v1/lobbies` (list/joinable)
- `GET /api/v1/lobbies/:id`
- `POST /api/v1/lobbies/:id/join`
- `POST /api/v1/lobbies/:id/leave`
- `POST /api/v1/lobbies/:id/ready`
- `POST /api/v1/lobbies/:id/unready`
- `POST /api/v1/lobbies/:id/start` (owner only)

### 6.4 Games
- `POST /api/v1/games/solo` – create a solo run for specified start/target slugs.
- `POST /api/v1/games/daily` – create a solo run for the current daily challenge.
- `GET /api/v1/games/:id` – get current game state and path.
- `POST /api/v1/games/:id/move` – perform a move (navigate to next article).
- `POST /api/v1/games/:id/finish` – finalize run when target reached.
- `GET /api/v1/games/history` – list recent games for the current user.

### 6.5 Content / Grokipedia
- `GET /api/v1/articles/:slug` (returns structured article data)
- `GET /api/v1/search?q=...` (proxy/search Grokipedia or internal index)

### 6.6 WebSockets
- `GET /ws/lobbies/:id` – lobby and game updates (join/leave/ready, countdown, game events).

Events (examples):
- `lobby_state` – full lobby snapshot.
- `player_joined`, `player_left`, `player_ready`, `player_unready`.
- `countdown` – lobby countdown to game start.
- `game_started`, `game_state`, `player_moved`, `player_finished`, `game_ended`.

### 6.7 Daily Challenges
- `GET /api/v1/daily` – get today’s daily start/target pair.

### 6.8 Ranked & Metrics
- `POST /api/v1/ranked/enqueue` – join basic ranked queue.
- `POST /api/v1/ranked/dequeue` – leave ranked queue.
- `GET /api/v1/ranked/leaderboard` – top users by rating.
- `GET /api/v1/admin/metrics` – internal metrics for monitoring.

---

## 7. Project Directory Structure (Monorepo)

At repo root:

```text
Grokipedia-speedrun/
  backend/
  frontend/
  infra/
  scripts/
  struct/        # planning + scraped reference HTML (existing)
  README.md
```

### 7.1 Backend (Go)

```text
backend/
  cmd/
    api/              # main HTTP/WS server
  internal/
    http/             # routers, middlewares, handlers
    auth/
    users/
    lobby/
    game/
    content/          # Grokipedia/search/article logic
    scraper/          # HTML parsing & scraping helpers
    realtime/         # WebSocket hub
    db/
      migrations/
      repository/     # DB access layer
  pkg/
    logger/
    config/
  go.mod
  go.sum
```

### 7.2 Frontend (React + TS/TSX)

```text
frontend/
  app/
    layout.tsx           # app shell
    globals.css
    page.tsx             # landing / home
    login/
      page.tsx
    signup/
      page.tsx
    profile/
      page.tsx           # profile, stats, ranked ladder, history
    lobbies/
      page.tsx           # lobby list
      [id]/
        page.tsx         # lobby detail (ready/start flow)
    game/
      solo/
        page.tsx         # single-player + daily challenge view
      multi/
        [id]/
          page.tsx       # multiplayer race view for a lobby game
    articles/
      [slug]/
        page.tsx         # Grokipedia article debug view
    replay/
      [id]/
        page.tsx         # read-only replay view for finished/ongoing runs
  components/
    ui/                  # shadcn/ui components
    article-links.tsx
    article-toc.tsx
  lib/
    api.ts               # typed REST client for backend API
    auth.ts              # auth helpers (login/signup/me, token storage)
    websocket.ts         # lobby WebSocket client helper
    utils.ts
  tailwind.config.*
  tsconfig.json
  package.json
```

### 7.3 Infra

```text
infra/
  docker-compose.yml    # postgres, backend, frontend
  db/
    init.sql            # optional bootstrap
  env/
    .env.example
```

---

## 8. Implementation Timeline

_Time estimates are rough and assume focused work; adjust based on your pace._

### Phase 0 – Project Scaffolding (0.5–1 day)
- **Backend**
  - Initialize Go module, basic HTTP server skeleton.
  - Set up config loading and logging.
- **Frontend**
  - Bootstrap React/Next.js + TS project.
  - Install TailwindCSS + shadcn/ui and reproduce basic Grokipedia-like shell.
- **Infra**
  - Add Docker + docker-compose with Postgres.
  - Create initial DB migration for `users` table.

### Phase 1 – Grokipedia Scraping & Content Model (1–2 days)
- **Backend**
  - Implement `content` + `scraper` modules.
  - Use `struct/search.html` and `struct/page.html` as reference for DOM structure.
  - Implement `GET /api/v1/articles/:id` and `GET /api/v1/search`.
  - Design and apply DB migrations for `articles`, `article_links`, `scrape_jobs`.
- **Frontend**
  - Add debug UI to search Grokipedia and view fetched article content.

### Phase 2 – Single-Player Speedrun MVP (2–3 days)
- **Backend**
  - Implement `games` table + repository.
  - APIs to create a solo game with start/target (random or chosen).
  - In-memory tracking of current article per session; persist final path when run ends.
- **Frontend**
  - Game view: article display + HUD (timer, click counter, breadcrumbs).
  - Implement navigation via valid outgoing links only.
  - Show run summary on finish.

### Phase 3 – Accounts & Profiles (1–2 days)
- **Backend**
  - Implement `auth` service (signup/login, token issuing).
  - Protect game endpoints for authenticated users.
  - Basic stats endpoints (e.g., total runs, best time).
- **Frontend**
  - Build login/sign-up flows with shadcn UI components.
  - Add simple profile page with recent runs.

### Phase 4 – Multiplayer Lobbies & Realtime (3–5 days)
- **Backend**
  - Implement `lobbies`, `lobby_members`, `games` integration.
  - WebSocket hub for `ws/lobbies/:id` with events for lobby state and game state.
  - Shared game start per lobby (synchronized countdown and start/target pair).
- **Frontend**
  - Lobby browser: list/join/create lobbies.
  - Lobby detail: show members, ready toggles, start button.
  - Integrate WebSockets to reflect real-time lobby & game updates.
  - Multiplayer race view: show other players’ progress and finish order.

### Phase 5 – Polish, Rules Enforcement & UX (2–4 days)
- Enforce detailed rules from `struct/rules.md` in UI & backend.
- Improve Grokipedia visual fidelity based on `/design-insp` images.
 - Add toasts, modals, and error states using shadcn/ui.
 - Add loading states, skeletons, optimistic updates where needed.
 - Basic analytics/logging for game outcomes and performance.

### Phase 6 – Deployment & Nice-to-Haves (ongoing)
- **Deployment**
  - Containerize backend + frontend.
  - Provision managed Postgres.
  - Set up environment variables and secrets (DB URL, JWT, CORS/allowed origins).
- **Monitoring & analytics**
  - Basic metrics for game count, lobby count, and users.
  - Track performance (latency, errors) and usage patterns.
- **Future features (optional)**
  - Ranked ladders and matchmaking.
  - Daily challenges and curated path puzzles.
  - Spectator mode and shared replays for ongoing/finished lobbies.
  - Social features (friends, invites, chat per lobby).

---

## 9. Open Questions / Decisions

- Require login for *all* runs, or allow anonymous single-player runs?
- Long-term Grokipedia data strategy: full local index vs. on-demand scraping.
- Exact UI direction based on `/design-insp` – how closely to match vs. customize.
- Scale of multiplayer (max players per lobby, concurrency limits).

This file should serve as the living blueprint for the project. As implementation progresses, update sections (especially data model, API changes, and timeline) to reflect reality.

---

## 10. API Cheatsheet (Quick Reference)

This is a quick, implementation-aligned summary of the most important endpoints. See section 6 for full details.

### Auth & Users
- `POST /api/v1/auth/signup` – create account.
- `POST /api/v1/auth/login` – log in, returns session token.
- `POST /api/v1/auth/logout` – log out (also clears cookie).
- `GET /api/v1/auth/me` – current authenticated user.
- `GET /api/v1/users/me` – current user profile.
- `GET /api/v1/users/me/stats` – aggregate solo stats (runs, best time, clicks).

### Content / Grokipedia
- `GET /api/v1/search?q=...` – search Grokipedia.
- `GET /api/v1/articles/:slug` – get structured article (content + outgoing links).

### Games (Solo + Daily + History)
- `POST /api/v1/games/solo` – create solo run for given start/target slugs.
- `POST /api/v1/games/daily` – create solo run for today’s daily challenge.
- `GET /api/v1/games/:id` – current game state (path, player, status).
- `POST /api/v1/games/:id/move` – move to next article (validates outgoing link).
- `POST /api/v1/games/:id/finish` – mark run as finished when at target.
- `GET /api/v1/games/history` – recent games for current user (for profile + replays).

### Daily Challenge
- `GET /api/v1/daily` – today’s start/target pair (shared across all players).

### Lobbies & Multiplayer
- `POST /api/v1/lobbies` – create lobby (public or private).
- `GET /api/v1/lobbies` – list open public lobbies.
- `GET /api/v1/lobbies/:id` – lobby detail (members, ready state).
- `GET /api/v1/lobbies/:id/game` – most recent game for lobby (if any).
- `POST /api/v1/lobbies/:id/join` – join lobby.
- `POST /api/v1/lobbies/:id/leave` – leave lobby.
- `POST /api/v1/lobbies/:id/ready` – ready up.
- `POST /api/v1/lobbies/:id/unready` – cancel ready.
- `POST /api/v1/lobbies/:id/start` – owner starts race (creates `game` + players, kicks off countdown).

### Ranked & Metrics
- `POST /api/v1/ranked/enqueue` – join ranked queue.
- `POST /api/v1/ranked/dequeue` – leave ranked queue.
- `GET /api/v1/ranked/leaderboard` – top users by rating.
- `GET /api/v1/admin/metrics` – internal metrics (users, games, lobbies, HTTP stats).

### WebSockets
- `GET /ws/lobbies/:id` – subscribe to lobby and game events.

Events (JSON messages):
- `lobby_state` – full state (members, ready, mode, status).
- `player_joined`, `player_left`, `player_ready`, `player_unready` – membership/ready changes.
- `countdown` – lobby countdown with `start_at` and `game_id`.
- `game_started` – lobby game became active.
- `game_state` – compact snapshot of all players for a game.

---

## 11. Frontend Route Cheatsheet

High-level mapping from **Next.js app routes** to the main backend APIs and use cases.

### Core navigation
- `/` (landing / home)
  - Overview of Grokipedia Speedrun and entry points into solo, lobbies, profile.
- `/login`
  - Uses `POST /api/v1/auth/login`.
- `/signup`
  - Uses `POST /api/v1/auth/signup`.

### Profile, stats, history
- `/profile`
  - Uses:
    - `GET /api/v1/auth/me` – current user.
    - `GET /api/v1/users/me/stats` – aggregate solo stats.
    - `GET /api/v1/games/history` – recent solo runs.
    - `GET /api/v1/ranked/leaderboard` – basic ranked ladder.
    - `POST /api/v1/ranked/enqueue` / `dequeue` – join/leave ranked queue.
  - Links to `/replay/[id]` for individual run replays.

### Articles & content
- `/articles/[slug]`
  - Uses `GET /api/v1/articles/:slug` to show parsed Grokipedia article content + outgoing links.
  - Intended as a debug/inspection view for article structure.

### Solo play
- `/game/solo`
  - Uses:
    - `GET /api/v1/daily` – load current daily start/target pair.
    - `POST /api/v1/games/daily` – start a daily challenge run.
    - `POST /api/v1/games/solo` – start a custom solo run (explicit start/target slugs).
    - `GET /api/v1/articles/:slug` – fetch current article content.
    - `POST /api/v1/games/:id/move` – move to next article.
    - `POST /api/v1/games/:id/finish` – complete run when target reached.

### Multiplayer lobbies & races
- `/lobbies`
  - Uses:
    - `GET /api/v1/lobbies` – list open public lobbies.
    - `POST /api/v1/lobbies` – create new public/private lobby.

- `/lobbies/[id]`
  - Uses:
    - `GET /api/v1/auth/me` – determine current user.
    - `GET /api/v1/lobbies/:id` – lobby detail (members, ready state, mode, status).
    - `POST /api/v1/lobbies/:id/join` / `leave` – membership.
    - `POST /api/v1/lobbies/:id/ready` / `unready` – ready state.
    - `POST /api/v1/lobbies/:id/start` – owner starts race.
    - `GET /api/v1/lobbies/:id/game` – lookup created game for lobby.
    - `GET /ws/lobbies/:id` – realtime lobby state, countdown, game events.
  - On `game_started`, navigates to `/game/multi/[id]`.

- `/game/multi/[id]`
  - Multiplayer race view for a specific game.
  - Uses:
    - `GET /api/v1/games/:id` – current player state + path.
    - `GET /api/v1/articles/:slug` – article content for current step.
    - `POST /api/v1/games/:id/move` – apply moves.
    - `POST /api/v1/games/:id/finish` – mark player finished.
    - `GET /ws/lobbies/:lobbyId` – receive `game_state` updates for all players.

### Replays
- `/replay/[id]`
  - Read-only replay of a finished or ongoing run.
  - Uses:
    - `GET /api/v1/games/:id` – load game state and full path.
    - `GET /api/v1/articles/:slug` – show article content for the final/current step.

# Grokipedia Speedrun – Implementation Timeline

This file is a **time-ordered execution plan** derived from `structure.md`. Use it as a checklist while building.

> Time estimates are rough and assume focused work. Adjust to your own pace.

---

## Phase 0 – Project Scaffolding (0.5–1 day)

- **Backend setup (Go)**
  - [x] Initialize Go module (`go mod init`).
  - [x] Add basic HTTP server (`cmd/api/main.go`).
  - [x] Add config loader (env-based) and logger package.
  - [x] Decide on router (chi or net/http with mux) and wire minimal health route.

- **Frontend setup (React/TS + shadcn/ui)**
  - [x] Scaffold React/Next.js + TypeScript app in `frontend/`.
  - [x] Install TailwindCSS and configure with shadcn/ui.
  - [x] Import a few shadcn components and replicate a minimal Grokipedia-like shell (header, main container).

- **Infra**
  - [x] Create `infra/docker-compose.yml` with Postgres service.
  - [x] Add `.env.example` for DB URL, JWT secret, etc.
  - [x] Add initial migration folder and a basic `Makefile` or scripts (run, migrate, test).

---

## Phase 1 – Grokipedia Scraping & Content Model (1–2 days)

- **DB model for content**
  - [x] Write migrations for:
    - [x] `articles` table.
    - [x] `article_links` table.
    - [x] `scrape_jobs` table (optional but useful for background refresh).
  - [x] Apply migrations to local Postgres.

- **Scraper & parsing (Go)**
  - [x] Create `internal/content` and `internal/scraper` packages.
  - [x] Inspect `struct/search.html` to understand Grokipedia search DOM.
  - [x] Inspect `struct/page.html` to understand article DOM (titles, content, links).
  - [x] Implement HTTP client wrapper with sensible timeouts.
  - [x] Implement search fetcher: Grokipedia search → parsed structured results.
  - [x] Implement article fetcher: Grokipedia article → parsed article + outgoing links.

- **Persistence layer**
  - [x] Create repository functions for `articles` and `article_links`.
  - [x] Implement caching logic: on request, check DB; if missing/stale, scrape + store.

- **API endpoints for content**
  - [x] `GET /api/v1/search?q=...` → use scraper/content service.
  - [x] `GET /api/v1/articles/:slug` → return structured article from DB + scrape if needed.

- **Frontend debug UI**
  - [x] Simple search page to call `/search` and display results.
  - [x] Article viewer to call `/articles/:id` and render main content + outgoing links.

---

## Phase 2 – Single-Player Speedrun MVP (2–3 days)

- **Game domain model**
  - [x] Add DB tables/migrations:
    - [x] `games` (for solo and multiplayer).
    - [x] `game_players` (even if only one for solo, keeps model consistent).
    - [x] `game_paths` (or JSON path field in `game_players`).

- **Game service (Go)**
  - [x] Implement `GameService` with:
    - [x] Create solo game: pick start/target (random or specified).
    - [x] Track current article and path (in-memory + in DB on finish).
    - [x] Validate moves: next article must be in outgoing links of current article.
    - [x] Finish game: compute time, clicks, persist stats.

- **Game APIs (solo)**
  - [x] `POST /api/v1/games/solo` – create a new solo run.
  - [x] `GET /api/v1/games/:id` – get current game state.
  - [x] `POST /api/v1/games/:id/move` – perform a move (navigate to next article).
  - [x] `POST /api/v1/games/:id/finish` – finalize run when target reached.

- **Frontend: solo play UI**
  - [x] Implement solo game page:
    - [x] Show article (title, content) inside Grokipedia-styled frame.
    - [x] Show HUD: timer, click counter, breadcrumb of visited pages.
    - [x] Show only valid outgoing links as clickable navigation.
  - [x] Implement run summary screen with time, clicks, path.

- **Rules enforcement (first pass)**
  - [x] No back button in UI – only forward moves from current article.
  - [x] Prevent arbitrary navigation by URL manipulation (validate on backend).

---

## Phase 3 – Accounts & Profiles (1–2 days)

- **DB & auth model**
  - [x] Create migrations for:
    - [x] `users` table.
    - [x] `sessions`/token store (if needed).
  - [x] Choose auth strategy: JWT vs. session cookies.

- **Auth service (Go)**
  - [x] Implement password hashing/verification.
  - [x] Implement:
    - [x] `POST /api/v1/auth/signup`.
    - [x] `POST /api/v1/auth/login`.
    - [x] `POST /api/v1/auth/logout`.
    - [x] `GET /api/v1/auth/me`.
  - [x] Middleware to inject `current_user` into request context for protected routes.

- **User stats & profiles**
  - [x] Add simple aggregate stats per user (total runs, total wins, etc.).
  - [x] Implement:
    - [x] `GET /api/v1/users/me`.
    - [x] `GET /api/v1/users/me/stats`.

- **Frontend: auth & profile**
  - [x] Build login/signup pages with shadcn/ui (forms, validation, toasts).
  - [x] Add authentication state handling (tokens or cookies) in frontend.
  - [x] Add profile page showing:
    - [x] Basic info (username, join date).
    - [x] Recent runs list.
    - [x] Simple stats (best times, shortest paths).

- **Integrate auth with solo game**
  - [x] Require login for saving runs (or decide on anonymous mode).
  - [x] Attach user_id to `games` and `game_players` records.

---

## Phase 4 – Multiplayer Lobbies & Realtime (3–5 days)

- **DB model for lobbies**
  - [x] Migrations for:
    - [x] `lobbies` table.
    - [x] `lobby_members` table.

- **Lobby service (Go)**
  - [x] Implement creation and listing of lobbies:
    - [x] `POST /api/v1/lobbies` – create.
    - [x] `GET /api/v1/lobbies` – list joinable.
    - [x] `GET /api/v1/lobbies/:id` – details.
  - [x] Implement membership actions:
    - [x] `POST /api/v1/lobbies/:id/join`.
    - [x] `POST /api/v1/lobbies/:id/leave`.
    - [x] `POST /api/v1/lobbies/:id/ready` / `unready`.
  	- [x] Hook lobbies into `games` (one game per lobby session).

- **Realtime/WebSockets layer**
  - [x] Implement WebSocket hub (`/ws/lobbies/:id`).
  - [x] Track connected clients per lobby.
  - [x] Define message schema for events:
    - [x] `lobby_state` (full snapshot).
    - [x] `player_joined`, `player_left`.
    - [x] `player_ready`, `player_unready`.
    - [x] `game_started`, `player_moved`, `player_finished`, `game_ended`.
  - [x] Implement broadcast logic from backend services to connected clients.

- **Multiplayer game flow**
	- [x] Lobby owner triggers start with `POST /api/v1/lobbies/:id/start`.
	- [x] Backend:
		- [x] Creates `game` + `game_players` for all ready members.
		- [x] Picks common start/target articles.
		- [x] Emits countdown events over WebSocket.
	- [x] When countdown ends, game becomes active and players can move.

- **Frontend: lobbies & race view**
  - [x] Lobby list page (public lobbies, filters, basic details).
  - [x] Lobby detail page:
    - [x] Show players and ready status.
    - [x] Ready/unready button.
    - [x] Start button for owner.
  - [x] WebSocket integration:
    - [x] Subscribe to lobby events and keep UI in sync.
    - [x] Show countdown, game start, and mid-game updates.
  - [x] Multiplayer game UI:
    - [x] Same article/HUD as solo, plus a panel for opponents:
      - [x] Their progress (articles visited or % progress).
      - [x] Finish times and final ranking.

---

## Phase 5 – Polish, Rules Enforcement & UX (2–4 days)

- **Deeper rules enforcement**
  - [ ] Align with `struct/rules.md` and classic speedrun rules.
  - [x] Confirm how to handle browser back/forward and mitigate via UI and backend validation.
  - [ ] Consider rate limiting or anti-abuse for scraping and game creation.

- **UX & design polish**
  - [x] Use `/design-insp` images and Grokipedia DOM as visual references.
  - [x] Apply consistent typography, spacing, and surface colors (Grok-like feel) via Tailwind and shadcn.
  - [x] Add toasts and dialogs for key flows (errors, game over, invitations).
  - [x] Add loading states, skeletons, and disabled states to avoid jank.

- **Performance & resilience**
  - [x] Cache popular articles and search results.
  - [x] Add basic logging around game events and scraping.
  - [ ] Add error handling and retries for Grokipedia requests.

---

## Phase 6 – Deployment & Nice-to-Haves (ongoing)

- **Deployment**
  - [x] Containerize backend and frontend.
  - [x] Configure docker-compose or k8s manifests for production-like setup.
  - [ ] Provision managed Postgres (e.g., cloud DB service).
  - [ ] Set proper env vars (DB URL, secrets, CORS, allowed origins).

- **Monitoring & analytics**
  - [x] Basic metrics for game count, lobby count, users.
  - [x] Track performance (latency, errors) and usage patterns.

- **Future features (optional)**
  - [x] Basic ranked ladder + queue (rating field, enqueue/dequeue, leaderboard).
  - [ ] Full matchmaking and rating updates after races.
  - [x] Daily challenges / curated start-target pairs.
  - [x] Spectator mode and shared replay URLs.
  - [ ] Social features (friends, invites, chat per lobby).

---

## How to Use This File

- Treat phases as **batches of work**; you can overlap them, but keeping order helps.
- Check off tasks as you complete them; refine or add bullets if your implementation differs.
- When `structure.md` changes (e.g., new APIs or tables), update this timeline to stay in sync.

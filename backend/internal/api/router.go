package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/cors"
	"github.com/gobwas/ws"
	"github.com/jackc/pgx/v5/pgxpool"

	"grokipedia-backend/internal/auth"
	"grokipedia-backend/internal/content"
	"grokipedia-backend/internal/db"
	"grokipedia-backend/internal/game"
	"grokipedia-backend/internal/realtime"
	"grokipedia-backend/internal/scraper"
	"grokipedia-backend/pkg/logger"
)

type Config struct {
	GrokipediaBaseURL string
	DatabaseURL       string
	RedisAddr         string
	AllowedOrigins    string
	AdminMetricsToken string
}

type API struct {
	content  *content.Service
	games    *game.Service
	auth     *auth.Service
	pool     *pgxpool.Pool
	log      *log.Logger
	realtime *realtime.Hub

	adminMetricsToken string

	totalRequests  uint64
	totalErrors    uint64
	totalLatencyNs uint64
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (w *statusRecorder) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func NewRouter(cfg Config) (http.Handler, error) {
	lg := logger.New()
	lg.Printf("initializing API router (baseURL=%s)", cfg.GrokipediaBaseURL)

	scraperClient := scraper.NewClient(cfg.GrokipediaBaseURL, 15*time.Second)

	var (
		repo content.Repository
		pool *pgxpool.Pool
	)

	if cfg.DatabaseURL != "" {
		lg.Printf("database URL configured; attempting to connect")
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		var err error
		pool, err = db.NewPool(ctx, cfg.DatabaseURL)
		if err != nil {
			lg.Printf("database connection failed: %v", err)
			return nil, fmt.Errorf("connect to database: %w", err)
		}

		if err := db.RunMigrations(ctx, pool); err != nil {
			lg.Printf("database migrations failed: %v", err)
			return nil, fmt.Errorf("run migrations: %w", err)
		}

		lg.Printf("database connection established and migrations applied successfully")
		repo = content.NewPostgresRepository(pool)
	} else {
		lg.Printf("no database URL configured; running without Postgres persistence")
	}

	var cache content.Cache
	if cfg.RedisAddr != "" {
		lg.Printf("redis cache enabled at %s", cfg.RedisAddr)
		cache = content.NewRedisCache(cfg.RedisAddr)
	} else {
		lg.Printf("no redis address configured; running without Redis cache")
	}

	svc := content.NewService(scraperClient, repo, cache, 12*time.Hour, 1*time.Hour)
	gameSvc := game.NewService(pool, svc)
	authSvc := auth.NewService(pool)
	realtimeHub := realtime.NewHub(pool, lg)
	api := &API{
		content:           svc,
		games:             gameSvc,
		auth:              authSvc,
		pool:              pool,
		log:               lg,
		realtime:          realtimeHub,
		adminMetricsToken: cfg.AdminMetricsToken,
	}

	r := chi.NewRouter()

	allowedOrigins := []string{"http://localhost:3000", "http://127.0.0.1:3000"}
	if cfg.AllowedOrigins != "" {
		parts := strings.Split(cfg.AllowedOrigins, ",")
		filtered := make([]string, 0, len(parts))
		for _, p := range parts {
			p = strings.TrimSpace(p)
			if p != "" {
				filtered = append(filtered, p)
			}
		}
		if len(filtered) > 0 {
			allowedOrigins = filtered
		}
	}

	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedOrigins,
		AllowedMethods:   []string{http.MethodGet, http.MethodPost, http.MethodOptions},
		AllowedHeaders:   []string{"Accept", "Content-Type", "Authorization"},
		ExposedHeaders:   []string{"Content-Type"},
		AllowCredentials: false,
		MaxAge:           300,
	}))

	r.Use(api.metricsMiddleware)
	r.Use(api.withCurrentUser)

	r.Get("/healthz", api.handleHealth)
	r.Get("/ws/lobbies/{id}", api.handleLobbyWebSocket)
	r.Get("/api/v1/search", api.handleSearch)
	r.Get("/api/v1/articles/{slug}", api.handleArticle)
	r.Get("/api/v1/articles/status", api.handleArticleStatuses)
	r.Get("/api/v1/daily", api.handleGetDailyChallenge)
	r.Post("/api/v1/games/solo", api.handleCreateSoloGame)
	r.Post("/api/v1/games/daily", api.handleCreateDailyGame)
	r.Get("/api/v1/games/{id}", api.handleGetGame)
	r.Post("/api/v1/games/{id}/move", api.handleMove)
	r.Post("/api/v1/games/{id}/finish", api.handleFinishGame)
	r.Get("/api/v1/games/history", api.handleGameHistory)
	r.Post("/api/v1/lobbies", api.handleCreateLobby)
	r.Get("/api/v1/lobbies", api.handleListLobbies)
	r.Get("/api/v1/lobbies/{id}", api.handleGetLobby)
	r.Get("/api/v1/lobbies/{id}/game", api.handleLobbyGame)
	r.Post("/api/v1/lobbies/{id}/join", api.handleJoinLobby)
	r.Post("/api/v1/lobbies/{id}/leave", api.handleLeaveLobby)
	r.Post("/api/v1/lobbies/{id}/ready", api.handleReadyLobby)
	r.Post("/api/v1/lobbies/{id}/unready", api.handleUnreadyLobby)
	r.Post("/api/v1/lobbies/{id}/start", api.handleStartLobby)
	r.Post("/api/v1/auth/signup", api.handleSignup)
	r.Post("/api/v1/auth/login", api.handleLogin)
	r.Post("/api/v1/auth/logout", api.handleLogout)
	r.Get("/api/v1/auth/me", api.handleMe)
	r.Post("/api/v1/session/signup", api.handleSignup)
	r.Post("/api/v1/session/login", api.handleLogin)
	r.Post("/api/v1/session/logout", api.handleLogout)
	r.Get("/api/v1/session/me", api.handleMe)
	r.Get("/api/v1/users/me", api.handleUserMe)
	r.Get("/api/v1/users/me/stats", api.handleUserStats)
	r.Post("/api/v1/ranked/enqueue", api.handleRankedEnqueue)
	r.Post("/api/v1/ranked/dequeue", api.handleRankedDequeue)
	r.Get("/api/v1/ranked/leaderboard", api.handleRankedLeaderboard)
	r.Get("/api/v1/admin/metrics", api.handleMetrics)

	return r, nil
}

func (a *API) metricsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		duration := time.Since(start)

		atomic.AddUint64(&a.totalRequests, 1)
		atomic.AddUint64(&a.totalLatencyNs, uint64(duration))
		if rec.status >= 500 {
			atomic.AddUint64(&a.totalErrors, 1)
		}
	})
}

func (a *API) handleHealth(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("ok"))
}

func (a *API) handleSearch(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	q := r.URL.Query().Get("q")
	if q == "" {
		if a.log != nil {
			a.log.Printf("search request rejected: missing q parameter")
		}
		http.Error(w, "missing q parameter", http.StatusBadRequest)
		return
	}

	if a.log != nil {
		a.log.Printf("search request received: q=%q", q)
	}

	results, err := a.content.Search(ctx, q)
	if err != nil {
		if a.log != nil {
			a.log.Printf("search error for q=%q: %v", q, err)
		}
		http.Error(w, "failed to fetch search results", http.StatusBadGateway)
		return
	}
	if results == nil {
		results = []scraper.SearchResult{}
	}

	if a.log != nil {
		a.log.Printf("search success: q=%q results=%d", q, len(results))
	}

	writeJSON(ctx, w, results)
}

func (a *API) handleArticle(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug := chi.URLParam(r, "slug")
	if slug == "" {
		if a.log != nil {
			a.log.Printf("article request rejected: missing slug")
		}
		http.Error(w, "missing article slug", http.StatusBadRequest)
		return
	}

	if a.log != nil {
		a.log.Printf("article request received: slug=%q", slug)
	}

	article, err := a.content.GetArticle(ctx, slug)
	if err != nil {
		if a.log != nil {
			a.log.Printf("article error for slug=%q: %v", slug, err)
		}
		http.Error(w, "failed to fetch article", http.StatusBadGateway)
		return
	}

	if a.log != nil {
		a.log.Printf("article success: slug=%q", slug)
	}

	writeJSON(ctx, w, article)
}

func (a *API) handleArticleStatuses(w http.ResponseWriter, r *http.Request) {
	if a.pool == nil {
		http.Error(w, "database not configured", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	param := r.URL.Query().Get("slugs")
	if strings.TrimSpace(param) == "" {
		http.Error(w, "slugs parameter is required", http.StatusBadRequest)
		return
	}

	parts := strings.Split(param, ",")
	seen := make(map[string]bool)
	slugs := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" || seen[p] {
			continue
		}
		seen[p] = true
		slugs = append(slugs, p)
	}

	if len(slugs) == 0 {
		writeJSON(ctx, w, []articleStatus{})
		return
	}

	const articlesQuery = `
SELECT slug
FROM articles
WHERE slug = ANY($1::text[])`

	const linksQuery = `
SELECT from_slug, COUNT(*)
FROM article_links
WHERE from_slug = ANY($1::text[])
GROUP BY from_slug`

	known := make(map[string]bool)
	rows, err := a.pool.Query(ctx, articlesQuery, slugs)
	if err != nil {
		http.Error(w, "failed to load article statuses", http.StatusInternalServerError)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			http.Error(w, "failed to load article statuses", http.StatusInternalServerError)
			return
		}
		known[slug] = true
	}
	if err := rows.Err(); err != nil {
		http.Error(w, "failed to load article statuses", http.StatusInternalServerError)
		return
	}

	linkCounts := make(map[string]int)
	linkRows, err := a.pool.Query(ctx, linksQuery, slugs)
	if err != nil {
		http.Error(w, "failed to load article statuses", http.StatusInternalServerError)
		return
	}
	defer linkRows.Close()
	for linkRows.Next() {
		var fromSlug string
		var count int
		if err := linkRows.Scan(&fromSlug, &count); err != nil {
			http.Error(w, "failed to load article statuses", http.StatusInternalServerError)
			return
		}
		linkCounts[fromSlug] = count
	}
	if err := linkRows.Err(); err != nil {
		http.Error(w, "failed to load article statuses", http.StatusInternalServerError)
		return
	}

	statuses := make([]articleStatus, 0, len(slugs))
	for _, slug := range slugs {
		count := linkCounts[slug]
		isKnown := known[slug]
		playable := isKnown && count > 0
		deadEnd := isKnown && count == 0
		statuses = append(statuses, articleStatus{
			Slug:     slug,
			Playable: playable,
			DeadEnd:  deadEnd,
		})
	}

	writeJSON(ctx, w, statuses)
}

type createSoloGameRequest struct {
	StartSlug   string `json:"start_slug"`
	TargetSlug  string `json:"target_slug"`
	DisplayName string `json:"display_name"`
}

type moveRequest struct {
	NextSlug string `json:"next_slug"`
}

type signupRequest struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type loginRequest struct {
	Identifier string `json:"identifier"`
	Password   string `json:"password"`
}

type authResponse struct {
	User  *auth.User `json:"user"`
	Token string     `json:"token"`
}

type userStatsResponse struct {
	TotalRuns    int64 `json:"total_runs"`
	FinishedRuns int64 `json:"finished_runs"`
	BestTimeMs   int64 `json:"best_time_ms"`
	TotalClicks  int64 `json:"total_clicks"`
}

type metricsResponse struct {
	Users struct {
		Total int64 `json:"total"`
	} `json:"users"`
	Games struct {
		Total    int64 `json:"total"`
		Finished int64 `json:"finished"`
	} `json:"games"`
	Lobbies struct {
		Total  int64 `json:"total"`
		Active int64 `json:"active"`
	} `json:"lobbies"`
	HTTP struct {
		TotalRequests uint64  `json:"total_requests"`
		TotalErrors   uint64  `json:"total_errors"`
		AvgLatencyMs  float64 `json:"avg_latency_ms"`
	} `json:"http"`
}

type rankedEntry struct {
	UserID   int64  `json:"user_id"`
	Username string `json:"username"`
	Rating   int64  `json:"rating"`
}

type dailyGameRequest struct {
	DisplayName string `json:"display_name"`
}

type dailyChallengeResponse struct {
	Date       string `json:"date"`
	StartSlug  string `json:"start_slug"`
	TargetSlug string `json:"target_slug"`
}

type articleStatus struct {
	Slug     string `json:"slug"`
	Playable bool   `json:"playable"`
	DeadEnd  bool   `json:"dead_end"`
}

func (a *API) handleCreateSoloGame(w http.ResponseWriter, r *http.Request) {
	if a.games == nil {
		http.Error(w, "game service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	var req createSoloGameRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}
	if req.StartSlug == "" || req.TargetSlug == "" {
		http.Error(w, "start_slug and target_slug are required", http.StatusBadRequest)
		return
	}

	if a.log != nil {
		a.log.Printf("create solo game: start=%q target=%q", req.StartSlug, req.TargetSlug)
	}

	var userID string
	if user := currentUserFromContext(ctx); user != nil {
		userID = strconv.FormatInt(user.ID, 10)
	}

	state, err := a.games.CreateSoloGame(ctx, userID, req.StartSlug, req.TargetSlug, req.DisplayName)
	if err != nil {
		if a.log != nil {
			a.log.Printf("create solo game error: %v", err)
		}
		http.Error(w, "failed to create game", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, state)
}

func (a *API) handleGetDailyChallenge(w http.ResponseWriter, r *http.Request) {
	if a.games == nil {
		http.Error(w, "game service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	challenge, err := a.games.GetOrCreateDailyChallenge(ctx, time.Now())
	if err != nil {
		if a.log != nil {
			a.log.Printf("daily challenge error: %v", err)
		}
		http.Error(w, "failed to load daily challenge", http.StatusInternalServerError)
		return
	}

	resp := dailyChallengeResponse{
		Date:       challenge.Date.UTC().Format("2006-01-02"),
		StartSlug:  challenge.StartArticleSlug,
		TargetSlug: challenge.TargetArticleSlug,
	}

	writeJSON(ctx, w, resp)
}

func (a *API) handleCreateDailyGame(w http.ResponseWriter, r *http.Request) {
	if a.games == nil {
		http.Error(w, "game service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	var req dailyGameRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}

	challenge, err := a.games.GetOrCreateDailyChallenge(ctx, time.Now())
	if err != nil {
		if a.log != nil {
			a.log.Printf("create daily game challenge error: %v", err)
		}
		http.Error(w, "failed to load daily challenge", http.StatusInternalServerError)
		return
	}

	var userID string
	if user := currentUserFromContext(ctx); user != nil {
		userID = strconv.FormatInt(user.ID, 10)
	}

	if a.log != nil {
		a.log.Printf("create daily game: date=%s start=%q target=%q", challenge.Date.Format("2006-01-02"), challenge.StartArticleSlug, challenge.TargetArticleSlug)
	}

	state, err := a.games.CreateSoloGame(ctx, userID, challenge.StartArticleSlug, challenge.TargetArticleSlug, req.DisplayName)
	if err != nil {
		if a.log != nil {
			a.log.Printf("create daily game error: %v", err)
		}
		http.Error(w, "failed to create daily game", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, state)
}

func (a *API) handleSignup(w http.ResponseWriter, r *http.Request) {
	if a.auth == nil {
		http.Error(w, "auth service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	var req signupRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}

	user, token, err := a.auth.Signup(ctx, req.Username, req.Email, req.Password)
	if err != nil {
		http.Error(w, "failed to sign up", http.StatusBadRequest)
		return
	}

	setSessionCookie(w, token)
	writeJSON(ctx, w, authResponse{User: user, Token: token})
}

func (a *API) handleLogin(w http.ResponseWriter, r *http.Request) {
	if a.auth == nil {
		http.Error(w, "auth service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	var req loginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}

	user, token, err := a.auth.Login(ctx, req.Identifier, req.Password)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			http.Error(w, "invalid credentials", http.StatusUnauthorized)
			return
		}
		http.Error(w, "failed to log in", http.StatusBadRequest)
		return
	}

	setSessionCookie(w, token)
	writeJSON(ctx, w, authResponse{User: user, Token: token})
}

func (a *API) handleLogout(w http.ResponseWriter, r *http.Request) {
	if a.auth == nil {
		http.Error(w, "auth service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	token := getTokenFromRequest(r)
	if token != "" {
		_ = a.auth.Logout(ctx, token)
	}

	http.SetCookie(w, &http.Cookie{
		Name:     "session_token",
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})

	w.WriteHeader(http.StatusNoContent)
}

func (a *API) handleMe(w http.ResponseWriter, r *http.Request) {
	if a.auth == nil {
		http.Error(w, "auth service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	user := currentUserFromContext(ctx)
	if user == nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	writeJSON(ctx, w, user)
}

func (a *API) handleUserMe(w http.ResponseWriter, r *http.Request) {
	if a.auth == nil {
		http.Error(w, "auth service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	user := currentUserFromContext(ctx)
	if user == nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	writeJSON(ctx, w, user)
}

func (a *API) handleUserStats(w http.ResponseWriter, r *http.Request) {
	if a.pool == nil {
		http.Error(w, "database not configured", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	user := currentUserFromContext(ctx)
	if user == nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	userID := strconv.FormatInt(user.ID, 10)
	const q = `
SELECT
    COUNT(*) AS total_runs,
    COUNT(*) FILTER (WHERE finished) AS finished_runs,
    COALESCE(MIN(finish_time_ms) FILTER (WHERE finished AND finish_time_ms IS NOT NULL), 0) AS best_time_ms,
    COALESCE(SUM(clicks), 0) AS total_clicks
FROM game_players
WHERE user_id = $1
`

	var stats userStatsResponse
	if err := a.pool.QueryRow(ctx, q, userID).Scan(
		&stats.TotalRuns,
		&stats.FinishedRuns,
		&stats.BestTimeMs,
		&stats.TotalClicks,
	); err != nil {
		if a.log != nil {
			a.log.Printf("user stats error for user_id=%s: %v", userID, err)
		}
		http.Error(w, "failed to load stats", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, stats)
}

func (a *API) handleRankedEnqueue(w http.ResponseWriter, r *http.Request) {
	if a.pool == nil {
		http.Error(w, "database not configured", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	user := currentUserFromContext(ctx)
	if user == nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	const q = `
INSERT INTO ranked_queue (user_id, enqueued_at)
VALUES ($1, now())
ON CONFLICT (user_id) DO UPDATE
SET enqueued_at = EXCLUDED.enqueued_at
`

	if _, err := a.pool.Exec(ctx, q, user.ID); err != nil {
		if a.log != nil {
			a.log.Printf("ranked enqueue error for user_id=%d: %v", user.ID, err)
		}
		http.Error(w, "failed to enqueue", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (a *API) handleRankedDequeue(w http.ResponseWriter, r *http.Request) {
	if a.pool == nil {
		http.Error(w, "database not configured", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	user := currentUserFromContext(ctx)
	if user == nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	const q = `
DELETE FROM ranked_queue
WHERE user_id = $1
`

	if _, err := a.pool.Exec(ctx, q, user.ID); err != nil {
		if a.log != nil {
			a.log.Printf("ranked dequeue error for user_id=%d: %v", user.ID, err)
		}
		http.Error(w, "failed to dequeue", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (a *API) handleRankedLeaderboard(w http.ResponseWriter, r *http.Request) {
	if a.pool == nil {
		http.Error(w, "database not configured", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	const q = `
SELECT id, username, rating
FROM users
ORDER BY rating DESC, id ASC
LIMIT 50
`

	rows, err := a.pool.Query(ctx, q)
	if err != nil {
		if a.log != nil {
			a.log.Printf("ranked leaderboard query error: %v", err)
		}
		http.Error(w, "failed to load leaderboard", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var ladder []rankedEntry
	for rows.Next() {
		var e rankedEntry
		if err := rows.Scan(&e.UserID, &e.Username, &e.Rating); err != nil {
			if a.log != nil {
				a.log.Printf("ranked leaderboard scan error: %v", err)
			}
			http.Error(w, "failed to load leaderboard", http.StatusInternalServerError)
			return
		}
		ladder = append(ladder, e)
	}
	if err := rows.Err(); err != nil {
		if a.log != nil {
			a.log.Printf("ranked leaderboard rows error: %v", err)
		}
		http.Error(w, "failed to load leaderboard", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, ladder)
}

func (a *API) handleMetrics(w http.ResponseWriter, r *http.Request) {
	if a.adminMetricsToken != "" {
		token := r.Header.Get("X-Metrics-Token")
		if token == "" {
			token = r.URL.Query().Get("token")
		}
		if token != a.adminMetricsToken {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
	}

	ctx := r.Context()
	var resp metricsResponse

	if a.pool != nil {
		if err := a.pool.QueryRow(ctx, "SELECT COUNT(*) FROM users").Scan(&resp.Users.Total); err != nil {
			if a.log != nil {
				a.log.Printf("metrics users count error: %v", err)
			}
		}

		if err := a.pool.QueryRow(ctx, "SELECT COUNT(*) FROM games").Scan(&resp.Games.Total); err != nil {
			if a.log != nil {
				a.log.Printf("metrics games count error: %v", err)
			}
		}

		if err := a.pool.QueryRow(ctx, "SELECT COUNT(*) FROM game_players WHERE finished").Scan(&resp.Games.Finished); err != nil {
			if a.log != nil {
				a.log.Printf("metrics finished games count error: %v", err)
			}
		}

		if err := a.pool.QueryRow(ctx, "SELECT COUNT(*) FROM lobbies").Scan(&resp.Lobbies.Total); err != nil {
			if a.log != nil {
				a.log.Printf("metrics lobbies count error: %v", err)
			}
		}

		if err := a.pool.QueryRow(ctx, "SELECT COUNT(*) FROM lobbies WHERE status IN ('open','in_game')").Scan(&resp.Lobbies.Active); err != nil {
			if a.log != nil {
				a.log.Printf("metrics active lobbies count error: %v", err)
			}
		}
	}

	totalReq := atomic.LoadUint64(&a.totalRequests)
	totalErr := atomic.LoadUint64(&a.totalErrors)
	totalLat := atomic.LoadUint64(&a.totalLatencyNs)

	resp.HTTP.TotalRequests = totalReq
	resp.HTTP.TotalErrors = totalErr
	if totalReq > 0 {
		resp.HTTP.AvgLatencyMs = float64(totalLat) / float64(totalReq) / 1e6
	}

	writeJSON(ctx, w, resp)
}

func (a *API) handleLobbyWebSocket(w http.ResponseWriter, r *http.Request) {
	if a.realtime == nil || a.pool == nil || a.auth == nil {
		http.Error(w, "realtime not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	user := currentUserFromContext(ctx)
	if user == nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		http.Error(w, "missing id", http.StatusBadRequest)
		return
	}
	lobbyID, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil || lobbyID <= 0 {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}

	conn, _, _, err := ws.UpgradeHTTP(r, w)
	if err != nil {
		if a.log != nil {
			a.log.Printf("websocket upgrade error for lobby_id=%d: %v", lobbyID, err)
		}
		return
	}

	if a.log != nil {
		a.log.Printf("websocket connected: lobby_id=%d user_id=%d", lobbyID, user.ID)
	}

	a.realtime.RegisterLobbyConnection(lobbyID, conn)
	a.realtime.BroadcastLobbyState(context.Background(), lobbyID)
}

func (a *API) handleGetGame(w http.ResponseWriter, r *http.Request) {
	if a.games == nil {
		http.Error(w, "game service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	id, err := parseGameID(r)
	if err != nil {
		http.Error(w, "invalid game id", http.StatusBadRequest)
		return
	}

	state, err := a.games.GetState(ctx, id)
	if err != nil {
		if errors.Is(err, game.ErrNotFound) {
			http.Error(w, "game not found", http.StatusNotFound)
			return
		}
		if a.log != nil {
			a.log.Printf("get game error: %v", err)
		}
		http.Error(w, "failed to get game", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, state)
}

func (a *API) handleMove(w http.ResponseWriter, r *http.Request) {
	if a.games == nil {
		http.Error(w, "game service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	id, err := parseGameID(r)
	if err != nil {
		http.Error(w, "invalid game id", http.StatusBadRequest)
		return
	}

	var req moveRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}
	if req.NextSlug == "" {
		http.Error(w, "next_slug is required", http.StatusBadRequest)
		return
	}

	state, err := a.games.Move(ctx, id, req.NextSlug)
	if err != nil {
		if errors.Is(err, game.ErrNotFound) {
			http.Error(w, "game not found", http.StatusNotFound)
			return
		}
		if errors.Is(err, game.ErrInvalidMove) {
			http.Error(w, "invalid move", http.StatusBadRequest)
			return
		}
		if errors.Is(err, game.ErrAlreadyFinished) {
			http.Error(w, "game already finished", http.StatusConflict)
			return
		}
		if a.log != nil {
			a.log.Printf("move error: %v", err)
		}
		http.Error(w, "failed to apply move", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, state)

	if a.realtime != nil {
		// Notify all lobby participants about the updated game state so
		// opponent progress can be shown in real time.
		a.realtime.BroadcastGameState(ctx, id)
	}
}

func (a *API) handleFinishGame(w http.ResponseWriter, r *http.Request) {
	if a.games == nil {
		http.Error(w, "game service not available", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	id, err := parseGameID(r)
	if err != nil {
		http.Error(w, "invalid game id", http.StatusBadRequest)
		return
	}

	state, err := a.games.Finish(ctx, id)
	if err != nil {
		if errors.Is(err, game.ErrNotFound) {
			http.Error(w, "game not found", http.StatusNotFound)
			return
		}
		if errors.Is(err, game.ErrAlreadyFinished) {
			http.Error(w, "game already finished", http.StatusConflict)
			return
		}
		if a.log != nil {
			a.log.Printf("finish game error: %v", err)
		}
		http.Error(w, "failed to finish game", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, state)

	if a.realtime != nil {
		// Broadcast final standings to all viewers in the lobby.
		a.realtime.BroadcastGameState(ctx, id)
	}
}

func writeJSON(_ context.Context, w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	encoder := json.NewEncoder(w)
	encoder.SetIndent("", "  ")
	_ = encoder.Encode(v)
}

func parseGameID(r *http.Request) (int64, error) {
	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		return 0, fmt.Errorf("missing id")
	}
	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		return 0, err
	}
	return id, nil
}

func getTokenFromRequest(r *http.Request) string {
	if c, err := r.Cookie("session_token"); err == nil && c.Value != "" {
		return c.Value
	}
	authHeader := r.Header.Get("Authorization")
	if len(authHeader) > 7 && (authHeader[:7] == "Bearer " || authHeader[:7] == "bearer ") {
		return authHeader[7:]
	}
	if token := r.URL.Query().Get("token"); token != "" {
		return token
	}
	if token := r.Header.Get("X-Session-Token"); token != "" {
		return token
	}
	return ""
}

func setSessionCookie(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:     "session_token",
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})
}

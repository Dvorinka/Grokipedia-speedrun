package api

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
)

type lobbySummary struct {
	ID          int64     `json:"id"`
	Code        string    `json:"code"`
	IsPrivate   bool      `json:"is_private"`
	Status      string    `json:"status"`
	Mode        string    `json:"mode"`
	CreatedAt   time.Time `json:"created_at"`
	MemberCount int64     `json:"member_count"`
}

type lobbyMember struct {
	UserID   int64     `json:"user_id"`
	Username string    `json:"username"`
	Role     string    `json:"role"`
	Ready    bool      `json:"ready"`
	JoinedAt time.Time `json:"joined_at"`
}

type lobbyDetail struct {
	ID        int64         `json:"id"`
	Code      string        `json:"code"`
	IsPrivate bool          `json:"is_private"`
	Status    string        `json:"status"`
	Mode      string        `json:"mode"`
	CreatedAt time.Time     `json:"created_at"`
	Members   []lobbyMember `json:"members"`
}

type lobbyGame struct {
	GameID            int64  `json:"game_id"`
	StartArticleSlug  string `json:"start_article_slug"`
	TargetArticleSlug string `json:"target_article_slug"`
	Status            string `json:"status"`
}

type createLobbyRequest struct {
	IsPrivate bool   `json:"is_private"`
	Mode      string `json:"mode"`
}

func (a *API) handleCreateLobby(w http.ResponseWriter, r *http.Request) {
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

	var req createLobbyRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}
	mode := req.Mode
	if mode == "" {
		mode = "time"
	}

	code, err := generateLobbyCode()
	if err != nil {
		http.Error(w, "failed to create lobby", http.StatusInternalServerError)
		return
	}

	const insertLobby = `
INSERT INTO lobbies (owner_user_id, code, is_private, status, mode, created_at)
VALUES ($1, $2, $3, 'open', $4, now())
RETURNING id, created_at
`

	var (
		lobbyID   int64
		createdAt time.Time
	)
	if err := a.pool.QueryRow(ctx, insertLobby, user.ID, code, req.IsPrivate, mode).Scan(&lobbyID, &createdAt); err != nil {
		if a.log != nil {
			a.log.Printf("create lobby insert error: %v", err)
		}
		http.Error(w, "failed to create lobby", http.StatusInternalServerError)
		return
	}

	const insertMember = `
INSERT INTO lobby_members (lobby_id, user_id, role, ready, joined_at)
VALUES ($1, $2, 'owner', FALSE, now())
ON CONFLICT DO NOTHING
`
	if _, err := a.pool.Exec(ctx, insertMember, lobbyID, user.ID); err != nil {
		if a.log != nil {
			a.log.Printf("create lobby member error: %v", err)
		}
		http.Error(w, "failed to create lobby", http.StatusInternalServerError)
		return
	}

	res := lobbyDetail{
		ID:        lobbyID,
		Code:      code,
		IsPrivate: req.IsPrivate,
		Status:    "open",
		Mode:      mode,
		CreatedAt: createdAt,
	}

	if a.realtime != nil {
		a.realtime.BroadcastLobbyState(ctx, lobbyID)
	}

	writeJSON(ctx, w, res)
}

func (a *API) handleListLobbies(w http.ResponseWriter, r *http.Request) {
	if a.pool == nil {
		http.Error(w, "database not configured", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	const q = `
SELECT
    l.id,
    l.code,
    l.is_private,
    l.status,
    l.mode,
    l.created_at,
    COUNT(m.id) AS member_count
FROM lobbies l
LEFT JOIN lobby_members m ON m.lobby_id = l.id AND m.left_at IS NULL
WHERE l.status = 'open' AND l.is_private = FALSE
GROUP BY l.id
ORDER BY l.created_at DESC
LIMIT 50
`

	rows, err := a.pool.Query(ctx, q)
	if err != nil {
		if a.log != nil {
			a.log.Printf("list lobbies query error: %v", err)
		}
		http.Error(w, "failed to list lobbies", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var lobbies []lobbySummary
	for rows.Next() {
		var l lobbySummary
		if err := rows.Scan(
			&l.ID,
			&l.Code,
			&l.IsPrivate,
			&l.Status,
			&l.Mode,
			&l.CreatedAt,
			&l.MemberCount,
		); err != nil {
			if a.log != nil {
				a.log.Printf("list lobbies scan error: %v", err)
			}
			http.Error(w, "failed to list lobbies", http.StatusInternalServerError)
			return
		}
		lobbies = append(lobbies, l)
	}
	if err := rows.Err(); err != nil {
		if a.log != nil {
			a.log.Printf("list lobbies rows error: %v", err)
		}
		http.Error(w, "failed to list lobbies", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, lobbies)
}

func (a *API) handleGetLobby(w http.ResponseWriter, r *http.Request) {
	if a.pool == nil {
		http.Error(w, "database not configured", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		http.Error(w, "missing id", http.StatusBadRequest)
		return
	}
	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}

	const lq = `
SELECT id, code, is_private, status, mode, created_at
FROM lobbies
WHERE id = $1
`

	var detail lobbyDetail
	if err := a.pool.QueryRow(ctx, lq, id).Scan(
		&detail.ID,
		&detail.Code,
		&detail.IsPrivate,
		&detail.Status,
		&detail.Mode,
		&detail.CreatedAt,
	); err != nil {
		if a.log != nil {
			a.log.Printf("get lobby error: %v", err)
		}
		http.Error(w, "lobby not found", http.StatusNotFound)
		return
	}

	const mq = `
SELECT
    m.user_id,
    u.username,
    m.role,
    m.ready,
    m.joined_at
FROM lobby_members m
JOIN users u ON u.id = m.user_id
WHERE m.lobby_id = $1 AND m.left_at IS NULL
ORDER BY m.joined_at ASC
`

	rows, err := a.pool.Query(ctx, mq, id)
	if err != nil {
		if a.log != nil {
			a.log.Printf("get lobby members error: %v", err)
		}
		http.Error(w, "failed to load lobby", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	for rows.Next() {
		var m lobbyMember
		if err := rows.Scan(&m.UserID, &m.Username, &m.Role, &m.Ready, &m.JoinedAt); err != nil {
			if a.log != nil {
				a.log.Printf("get lobby members scan error: %v", err)
			}
			http.Error(w, "failed to load lobby", http.StatusInternalServerError)
			return
		}
		detail.Members = append(detail.Members, m)
	}
	if err := rows.Err(); err != nil {
		if a.log != nil {
			a.log.Printf("get lobby members rows error: %v", err)
		}
		http.Error(w, "failed to load lobby", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, detail)
}

func (a *API) handleLobbyGame(w http.ResponseWriter, r *http.Request) {
	if a.pool == nil {
		http.Error(w, "database not configured", http.StatusServiceUnavailable)
		return
	}

	ctx := r.Context()
	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		http.Error(w, "missing id", http.StatusBadRequest)
		return
	}
	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}

	const q = `
SELECT id, start_article_slug, target_article_slug, status
FROM games
WHERE lobby_id = $1
ORDER BY started_at DESC
LIMIT 1
`

	var res lobbyGame
	if err := a.pool.QueryRow(ctx, q, id).Scan(&res.GameID, &res.StartArticleSlug, &res.TargetArticleSlug, &res.Status); err != nil {
		if a.log != nil {
			a.log.Printf("lobby game query error for lobby_id=%d: %v", id, err)
		}
		http.Error(w, "game not found", http.StatusNotFound)
		return
	}

	writeJSON(ctx, w, res)
}

func (a *API) handleJoinLobby(w http.ResponseWriter, r *http.Request) {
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

	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		http.Error(w, "missing id", http.StatusBadRequest)
		return
	}
	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}

	const insertMember = `
INSERT INTO lobby_members (lobby_id, user_id, role, ready, joined_at, left_at)
VALUES ($1, $2, 'player', FALSE, now(), NULL)
ON CONFLICT (lobby_id, user_id) DO UPDATE
SET left_at = NULL
`
	if _, err := a.pool.Exec(ctx, insertMember, id, user.ID); err != nil {
		if a.log != nil {
			a.log.Printf("join lobby error: %v", err)
		}
		http.Error(w, "failed to join lobby", http.StatusInternalServerError)
		return
	}

	if a.realtime != nil {
		a.realtime.BroadcastLobbyEvent(ctx, id, "player_joined")
		a.realtime.BroadcastLobbyState(ctx, id)
	}

	w.WriteHeader(http.StatusNoContent)
}

func (a *API) handleLeaveLobby(w http.ResponseWriter, r *http.Request) {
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

	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		http.Error(w, "missing id", http.StatusBadRequest)
		return
	}
	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}

	const updateMember = `
UPDATE lobby_members
SET left_at = now(), ready = FALSE
WHERE lobby_id = $1 AND user_id = $2 AND left_at IS NULL
`
	if _, err := a.pool.Exec(ctx, updateMember, id, user.ID); err != nil {
		if a.log != nil {
			a.log.Printf("leave lobby error: %v", err)
		}
		http.Error(w, "failed to leave lobby", http.StatusInternalServerError)
		return
	}

	if a.realtime != nil {
		a.realtime.BroadcastLobbyEvent(ctx, id, "player_left")
		a.realtime.BroadcastLobbyState(ctx, id)
	}

	w.WriteHeader(http.StatusNoContent)
}

func (a *API) handleReadyLobby(w http.ResponseWriter, r *http.Request) {
	updateLobbyReady(w, r, a, true)
}

func (a *API) handleUnreadyLobby(w http.ResponseWriter, r *http.Request) {
	updateLobbyReady(w, r, a, false)
}

func updateLobbyReady(w http.ResponseWriter, r *http.Request, a *API, ready bool) {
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

	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		http.Error(w, "missing id", http.StatusBadRequest)
		return
	}
	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}

	const updateMember = `
UPDATE lobby_members
SET ready = $3
WHERE lobby_id = $1 AND user_id = $2 AND left_at IS NULL
`
	if _, err := a.pool.Exec(ctx, updateMember, id, user.ID, ready); err != nil {
		if a.log != nil {
			a.log.Printf("update ready error: %v", err)
		}
		http.Error(w, "failed to update ready state", http.StatusInternalServerError)
		return
	}

	if a.realtime != nil {
		if ready {
			a.realtime.BroadcastLobbyEvent(ctx, id, "player_ready")
		} else {
			a.realtime.BroadcastLobbyEvent(ctx, id, "player_unready")
		}
		a.realtime.BroadcastLobbyState(ctx, id)
	}

	w.WriteHeader(http.StatusNoContent)
}

func (a *API) handleStartLobby(w http.ResponseWriter, r *http.Request) {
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

	idStr := chi.URLParam(r, "id")
	if idStr == "" {
		http.Error(w, "missing id", http.StatusBadRequest)
		return
	}
	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}

	tx, err := a.pool.Begin(ctx)
	if err != nil {
		if a.log != nil {
			a.log.Printf("start lobby begin tx error: %v", err)
		}
		http.Error(w, "failed to start lobby", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback(ctx)

	const selectLobby = `
SELECT owner_user_id, status, mode
FROM lobbies
WHERE id = $1
FOR UPDATE
`

	var ownerID int64
	var status, mode string
	if err := tx.QueryRow(ctx, selectLobby, id).Scan(&ownerID, &status, &mode); err != nil {
		if a.log != nil {
			a.log.Printf("start lobby load error: %v", err)
		}
		http.Error(w, "lobby not found", http.StatusNotFound)
		return
	}

	if ownerID != user.ID {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	if status != "open" {
		http.Error(w, "lobby is not open", http.StatusConflict)
		return
	}

	const readinessQuery = `
SELECT
    COUNT(*) FILTER (WHERE ready AND left_at IS NULL) AS ready_count,
    COUNT(*) FILTER (WHERE left_at IS NULL) AS active_count
FROM lobby_members
WHERE lobby_id = $1
FOR UPDATE
`

	var readyCount, activeCount int64
	if err := tx.QueryRow(ctx, readinessQuery, id).Scan(&readyCount, &activeCount); err != nil {
		if a.log != nil {
			a.log.Printf("start lobby readiness error: %v", err)
		}
		http.Error(w, "failed to inspect lobby readiness", http.StatusInternalServerError)
		return
	}
	if activeCount == 0 || readyCount == 0 || readyCount != activeCount {
		http.Error(w, "all players must be ready to start", http.StatusBadRequest)
		return
	}

	const membersQuery = `
SELECT m.user_id, u.username
FROM lobby_members m
JOIN users u ON u.id = m.user_id
WHERE m.lobby_id = $1 AND m.left_at IS NULL AND m.ready = TRUE
ORDER BY m.joined_at ASC
`

	rows, err := tx.Query(ctx, membersQuery, id)
	if err != nil {
		if a.log != nil {
			a.log.Printf("start lobby members query error: %v", err)
		}
		http.Error(w, "failed to load lobby members", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var memberUserIDs []string
	var memberDisplayNames []string
	for rows.Next() {
		var uid int64
		var username string
		if err := rows.Scan(&uid, &username); err != nil {
			if a.log != nil {
				a.log.Printf("start lobby members scan error: %v", err)
			}
			http.Error(w, "failed to load lobby members", http.StatusInternalServerError)
			return
		}
		memberUserIDs = append(memberUserIDs, strconv.FormatInt(uid, 10))
		memberDisplayNames = append(memberDisplayNames, username)
	}
	if err := rows.Err(); err != nil {
		if a.log != nil {
			a.log.Printf("start lobby members rows error: %v", err)
		}
		http.Error(w, "failed to load lobby members", http.StatusInternalServerError)
		return
	}
	if len(memberUserIDs) == 0 {
		http.Error(w, "no ready players in lobby", http.StatusBadRequest)
		return
	}

	const randomArticles = `
SELECT a.slug
FROM articles a
WHERE EXISTS (
	SELECT 1
	FROM article_links al
	WHERE al.from_slug = a.slug
)
ORDER BY random()
LIMIT 2
`

	articleRows, err := tx.Query(ctx, randomArticles)
	if err != nil {
		if a.log != nil {
			a.log.Printf("start lobby random articles query error: %v", err)
		}
		http.Error(w, "failed to choose start and target", http.StatusInternalServerError)
		return
	}
	defer articleRows.Close()

	var slugs []string
	for articleRows.Next() {
		var slug string
		if err := articleRows.Scan(&slug); err != nil {
			if a.log != nil {
				a.log.Printf("start lobby random articles scan error: %v", err)
			}
			http.Error(w, "failed to choose start and target", http.StatusInternalServerError)
			return
		}
		slugs = append(slugs, slug)
	}
	if err := articleRows.Err(); err != nil {
		if a.log != nil {
			a.log.Printf("start lobby random articles rows error: %v", err)
		}
		http.Error(w, "failed to choose start and target", http.StatusInternalServerError)
		return
	}
	if len(slugs) < 2 {
		http.Error(w, "not enough articles to start game", http.StatusServiceUnavailable)
		return
	}

	startSlug := slugs[0]
	targetSlug := slugs[1]

	const insertGame = `
INSERT INTO games (lobby_id, start_article_slug, target_article_slug, status, mode, started_at)
VALUES ($1, $2, $3, 'pending', $4, now())
RETURNING id
`

	var gameID int64
	if err := tx.QueryRow(ctx, insertGame, id, startSlug, targetSlug, mode).Scan(&gameID); err != nil {
		if a.log != nil {
			a.log.Printf("start lobby insert game error: %v", err)
		}
		http.Error(w, "failed to start lobby", http.StatusInternalServerError)
		return
	}

	const insertPlayer = `
INSERT INTO game_players (game_id, user_id, display_name, current_article_slug, clicks, finished, finish_time_ms)
VALUES ($1, $2, $3, $4, 0, FALSE, NULL)
RETURNING id
`

	const insertPath = `
INSERT INTO game_paths (game_id, player_id, step_index, article_slug, visited_at)
VALUES ($1, $2, $3, $4, now())
`

	for i, uid := range memberUserIDs {
		var playerID int64
		if err := tx.QueryRow(ctx, insertPlayer, gameID, uid, memberDisplayNames[i], startSlug).Scan(&playerID); err != nil {
			if a.log != nil {
				a.log.Printf("start lobby insert player error: %v", err)
			}
			http.Error(w, "failed to start lobby", http.StatusInternalServerError)
			return
		}
		if _, err := tx.Exec(ctx, insertPath, gameID, playerID, 0, startSlug); err != nil {
			if a.log != nil {
				a.log.Printf("start lobby insert path error: %v", err)
			}
			http.Error(w, "failed to start lobby", http.StatusInternalServerError)
			return
		}
	}

	const updateLobbyStatus = `
UPDATE lobbies
SET status = 'in_game'
WHERE id = $1
`
	if _, err := tx.Exec(ctx, updateLobbyStatus, id); err != nil {
		if a.log != nil {
			a.log.Printf("start lobby status update error: %v", err)
		}
		http.Error(w, "failed to start lobby", http.StatusInternalServerError)
		return
	}

	if err := tx.Commit(ctx); err != nil {
		if a.log != nil {
			a.log.Printf("start lobby commit error: %v", err)
		}
		http.Error(w, "failed to start lobby", http.StatusInternalServerError)
		return
	}

	if a.realtime != nil {
		a.realtime.BroadcastLobbyState(ctx, id)
		a.realtime.StartLobbyCountdown(id, gameID, 3*time.Second)
	}

	w.WriteHeader(http.StatusNoContent)
}

func generateLobbyCode() (string, error) {
	// Generate a random 6-digit numeric code in the range [000000, 999999].
	b := make([]byte, 4)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	n := uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])
	code := n % 1000000
	return fmt.Sprintf("%06d", code), nil
}

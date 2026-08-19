package realtime

import (
	"context"
	"encoding/json"
	"log"
	"net"
	"sync"
	"time"

	"github.com/gobwas/ws/wsutil"
	"github.com/jackc/pgx/v5/pgxpool"
)

type LobbyMember struct {
	UserID   int64     `json:"user_id"`
	Username string    `json:"username"`
	Role     string    `json:"role"`
	Ready    bool      `json:"ready"`
	JoinedAt time.Time `json:"joined_at"`
}

type LobbyState struct {
	ID        int64         `json:"id"`
	Code      string        `json:"code"`
	IsPrivate bool          `json:"is_private"`
	Status    string        `json:"status"`
	Mode      string        `json:"mode"`
	CreatedAt time.Time     `json:"created_at"`
	Members   []LobbyMember `json:"members"`
}

type Message struct {
	Type  string      `json:"type"`
	Lobby *LobbyState `json:"lobby,omitempty"`
}

type Hub struct {
	pool *pgxpool.Pool
	log  *log.Logger

	mu         sync.RWMutex
	lobbyConns map[int64]map[net.Conn]struct{}
}

func NewHub(pool *pgxpool.Pool, lg *log.Logger) *Hub {
	if pool == nil {
		return nil
	}
	return &Hub{
		pool:       pool,
		log:        lg,
		lobbyConns: make(map[int64]map[net.Conn]struct{}),
	}
}

func (h *Hub) RegisterLobbyConnection(lobbyID int64, conn net.Conn) {
	if h == nil || h.pool == nil {
		_ = conn.Close()
		return
	}

	h.mu.Lock()
	conns, ok := h.lobbyConns[lobbyID]
	if !ok {
		conns = make(map[net.Conn]struct{})
		h.lobbyConns[lobbyID] = conns
	}
	conns[conn] = struct{}{}
	h.mu.Unlock()
}

func (h *Hub) BroadcastLobbyState(ctx context.Context, lobbyID int64) {
	if h == nil || h.pool == nil {
		return
	}

	state, err := h.loadLobbyState(ctx, lobbyID)
	if err != nil {
		if h.log != nil {
			h.log.Printf("realtime: load lobby state error for lobby_id=%d: %v", lobbyID, err)
		}
		return
	}
	if state == nil {
		return
	}

	msg := Message{Type: "lobby_state", Lobby: state}
	data, err := json.Marshal(msg)
	if err != nil {
		if h.log != nil {
			h.log.Printf("realtime: marshal lobby state error for lobby_id=%d: %v", lobbyID, err)
		}
		return
	}

	h.broadcastToLobby(lobbyID, data)
}

func (h *Hub) removeConnection(lobbyID int64, conn net.Conn) {
	h.mu.Lock()
	defer h.mu.Unlock()

	conns, ok := h.lobbyConns[lobbyID]
	if !ok {
		return
	}
	if _, exists := conns[conn]; !exists {
		return
	}
	delete(conns, conn)
	_ = conn.Close()
	if len(conns) == 0 {
		delete(h.lobbyConns, lobbyID)
	}
}

func (h *Hub) broadcastToLobby(lobbyID int64, data []byte) {
	h.mu.RLock()
	connsMap := h.lobbyConns[lobbyID]
	var conns []net.Conn
	for c := range connsMap {
		conns = append(conns, c)
	}
	h.mu.RUnlock()

	for _, c := range conns {
		if err := wsutil.WriteServerText(c, data); err != nil {
			if h.log != nil {
				h.log.Printf("realtime: write error for lobby_id=%d: %v", lobbyID, err)
			}
			h.removeConnection(lobbyID, c)
		}
	}
}

type LobbyEventMessage struct {
	Type    string `json:"type"`
	LobbyID int64  `json:"lobby_id"`
}

// BroadcastLobbyEvent sends a simple typed event like
// "player_joined" / "player_left" / "player_ready" / "player_unready"
// to all WebSocket clients connected to the given lobby.
func (h *Hub) BroadcastLobbyEvent(_ context.Context, lobbyID int64, eventType string) {
	if h == nil || h.pool == nil {
		return
	}

	msg := LobbyEventMessage{Type: eventType, LobbyID: lobbyID}
	data, err := json.Marshal(msg)
	if err != nil {
		if h.log != nil {
			h.log.Printf("realtime: marshal lobby event error for lobby_id=%d: %v", lobbyID, err)
		}
		return
	}

	h.broadcastToLobby(lobbyID, data)
}

type CountdownMessage struct {
	Type    string    `json:"type"`
	LobbyID int64     `json:"lobby_id"`
	GameID  int64     `json:"game_id"`
	StartAt time.Time `json:"start_at"`
}

type GameStartedMessage struct {
	Type              string `json:"type"`
	LobbyID           int64  `json:"lobby_id"`
	GameID            int64  `json:"game_id"`
	StartArticleSlug  string `json:"start_article_slug"`
	TargetArticleSlug string `json:"target_article_slug"`
}

// StartLobbyCountdown emits a countdown event and, after the given delay,
// marks the game as active, then broadcasts a game_started event and the
// initial game_state snapshot.
func (h *Hub) StartLobbyCountdown(lobbyID, gameID int64, delay time.Duration) {
	if h == nil || h.pool == nil {
		return
	}

	startAt := time.Now().Add(delay).UTC()
	countdown := CountdownMessage{
		Type:    "countdown",
		LobbyID: lobbyID,
		GameID:  gameID,
		StartAt: startAt,
	}
	data, err := json.Marshal(countdown)
	if err != nil {
		if h.log != nil {
			h.log.Printf("realtime: marshal countdown error for lobby_id=%d game_id=%d: %v", lobbyID, gameID, err)
		}
		return
	}

	h.broadcastToLobby(lobbyID, data)

	go func() {
		// Sleep until countdown should complete, then activate the game.
		timer := time.NewTimer(delay)
		defer timer.Stop()
		<-timer.C

		ctx := context.Background()
		const updateGame = `
UPDATE games
SET status = 'active',
    started_at = now()
WHERE id = $1 AND status = 'pending'
RETURNING start_article_slug, target_article_slug
`

		var startSlug, targetSlug string
		if err := h.pool.QueryRow(ctx, updateGame, gameID).Scan(&startSlug, &targetSlug); err != nil {
			if h.log != nil {
				h.log.Printf("realtime: activate game error for lobby_id=%d game_id=%d: %v", lobbyID, gameID, err)
			}
			return
		}

		started := GameStartedMessage{
			Type:              "game_started",
			LobbyID:           lobbyID,
			GameID:            gameID,
			StartArticleSlug:  startSlug,
			TargetArticleSlug: targetSlug,
		}
		startedData, err := json.Marshal(started)
		if err != nil {
			if h.log != nil {
				h.log.Printf("realtime: marshal game_started error for lobby_id=%d game_id=%d: %v", lobbyID, gameID, err)
			}
			return
		}

		h.broadcastToLobby(lobbyID, startedData)
		h.BroadcastGameState(ctx, gameID)
	}()
}

type GamePlayer struct {
	PlayerID           int64  `json:"player_id"`
	UserID             string `json:"user_id,omitempty"`
	DisplayName        string `json:"display_name,omitempty"`
	CurrentArticleSlug string `json:"current_article_slug"`
	Clicks             int    `json:"clicks"`
	Finished           bool   `json:"finished"`
	FinishTimeMs       int64  `json:"finish_time_ms"`
}

type GameStateMessage struct {
	Type    string       `json:"type"`
	LobbyID int64        `json:"lobby_id"`
	GameID  int64        `json:"game_id"`
	Players []GamePlayer `json:"players"`
}

// BroadcastGameState loads all players for a given game and broadcasts a
// compact game_state snapshot to the corresponding lobby's WebSocket
// subscribers.
func (h *Hub) BroadcastGameState(ctx context.Context, gameID int64) {
	if h == nil || h.pool == nil {
		return
	}

	const gameQuery = `
SELECT lobby_id
FROM games
WHERE id = $1
`

	var lobbyID int64
	if err := h.pool.QueryRow(ctx, gameQuery, gameID).Scan(&lobbyID); err != nil {
		if h.log != nil {
			h.log.Printf("realtime: load game lobby_id error for game_id=%d: %v", gameID, err)
		}
		return
	}
	if lobbyID == 0 {
		return
	}

	const playersQuery = `
SELECT id, COALESCE(user_id, ''), COALESCE(display_name, ''), COALESCE(current_article_slug, ''), clicks, finished, COALESCE(finish_time_ms, 0)
FROM game_players
WHERE game_id = $1
ORDER BY id ASC
`

	rows, err := h.pool.Query(ctx, playersQuery, gameID)
	if err != nil {
		if h.log != nil {
			h.log.Printf("realtime: load game players error for game_id=%d: %v", gameID, err)
		}
		return
	}
	defer rows.Close()

	var players []GamePlayer
	for rows.Next() {
		var p GamePlayer
		if err := rows.Scan(&p.PlayerID, &p.UserID, &p.DisplayName, &p.CurrentArticleSlug, &p.Clicks, &p.Finished, &p.FinishTimeMs); err != nil {
			if h.log != nil {
				h.log.Printf("realtime: scan game player error for game_id=%d: %v", gameID, err)
			}
			return
		}
		players = append(players, p)
	}
	if err := rows.Err(); err != nil {
		if h.log != nil {
			h.log.Printf("realtime: game players rows error for game_id=%d: %v", gameID, err)
		}
		return
	}

	msg := GameStateMessage{
		Type:    "game_state",
		LobbyID: lobbyID,
		GameID:  gameID,
		Players: players,
	}
	data, err := json.Marshal(msg)
	if err != nil {
		if h.log != nil {
			h.log.Printf("realtime: marshal game_state error for game_id=%d: %v", gameID, err)
		}
		return
	}

	h.broadcastToLobby(lobbyID, data)
}

func (h *Hub) loadLobbyState(ctx context.Context, lobbyID int64) (*LobbyState, error) {
	const lobbyQuery = `
SELECT id, code, is_private, status, mode, created_at
FROM lobbies
WHERE id = $1
`

	const membersQuery = `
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

	var state LobbyState
	if err := h.pool.QueryRow(ctx, lobbyQuery, lobbyID).Scan(
		&state.ID,
		&state.Code,
		&state.IsPrivate,
		&state.Status,
		&state.Mode,
		&state.CreatedAt,
	); err != nil {
		return nil, err
	}

	rows, err := h.pool.Query(ctx, membersQuery, lobbyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var m LobbyMember
		if err := rows.Scan(&m.UserID, &m.Username, &m.Role, &m.Ready, &m.JoinedAt); err != nil {
			return nil, err
		}
		state.Members = append(state.Members, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return &state, nil
}

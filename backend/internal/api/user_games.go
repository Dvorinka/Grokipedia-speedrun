package api

import (
	"net/http"
	"strconv"
	"time"
)

type userGameSummary struct {
	GameID            int64      `json:"game_id"`
	StartArticleSlug  string     `json:"start_article_slug"`
	TargetArticleSlug string     `json:"target_article_slug"`
	StartedAt         time.Time  `json:"started_at"`
	EndedAt           *time.Time `json:"ended_at,omitempty"`
	Clicks            int        `json:"clicks"`
	Finished          bool       `json:"finished"`
	FinishTimeMs      int64      `json:"finish_time_ms"`
}

// handleGameHistory returns a summary of recent solo runs for the current user.
func (a *API) handleGameHistory(w http.ResponseWriter, r *http.Request) {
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
    g.id,
    g.start_article_slug,
    g.target_article_slug,
    g.started_at,
    g.ended_at,
    p.clicks,
    p.finished,
    COALESCE(p.finish_time_ms, 0) AS finish_time_ms
FROM games g
JOIN game_players p ON p.game_id = g.id
WHERE p.user_id = $1
ORDER BY g.started_at DESC
LIMIT 20
`

	rows, err := a.pool.Query(ctx, q, userID)
	if err != nil {
		if a.log != nil {
			a.log.Printf("game history query error for user_id=%s: %v", userID, err)
		}
		http.Error(w, "failed to load history", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var history []userGameSummary
	for rows.Next() {
		var item userGameSummary
		if err := rows.Scan(
			&item.GameID,
			&item.StartArticleSlug,
			&item.TargetArticleSlug,
			&item.StartedAt,
			&item.EndedAt,
			&item.Clicks,
			&item.Finished,
			&item.FinishTimeMs,
		); err != nil {
			if a.log != nil {
				a.log.Printf("game history scan error for user_id=%s: %v", userID, err)
			}
			http.Error(w, "failed to load history", http.StatusInternalServerError)
			return
		}
		history = append(history, item)
	}
	if err := rows.Err(); err != nil {
		if a.log != nil {
			a.log.Printf("game history rows error for user_id=%s: %v", userID, err)
		}
		http.Error(w, "failed to load history", http.StatusInternalServerError)
		return
	}

	writeJSON(ctx, w, history)
}

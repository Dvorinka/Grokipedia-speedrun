package game

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"grokipedia-backend/internal/content"
	"grokipedia-backend/internal/scraper"
)

var (
	ErrNotFound        = errors.New("game not found")
	ErrInvalidMove     = errors.New("invalid move")
	ErrAlreadyFinished = errors.New("game already finished")
)

type Service struct {
	pool    *pgxpool.Pool
	content *content.Service
}

type PlayerState struct {
	ID                 int64  `json:"id"`
	DisplayName        string `json:"display_name,omitempty"`
	CurrentArticleSlug string `json:"current_article_slug"`
	Clicks             int    `json:"clicks"`
	Finished           bool   `json:"finished"`
	FinishTimeMs       int64  `json:"finish_time_ms"`
}

type PathStep struct {
	StepIndex   int       `json:"step_index"`
	ArticleSlug string    `json:"article_slug"`
	VisitedAt   time.Time `json:"visited_at"`
}

type State struct {
	ID                int64       `json:"id"`
	LobbyID           int64       `json:"lobby_id"`
	StartArticleSlug  string      `json:"start_article_slug"`
	TargetArticleSlug string      `json:"target_article_slug"`
	Status            string      `json:"status"`
	StartedAt         time.Time   `json:"started_at"`
	EndedAt           *time.Time  `json:"ended_at,omitempty"`
	Player            PlayerState `json:"player"`
	Path              []PathStep  `json:"path"`
}

type DailyChallenge struct {
	Date              time.Time `json:"date"`
	StartArticleSlug  string    `json:"start_article_slug"`
	TargetArticleSlug string    `json:"target_article_slug"`
}

func NewService(pool *pgxpool.Pool, contentSvc *content.Service) *Service {
	if pool == nil || contentSvc == nil {
		return nil
	}
	return &Service{
		pool:    pool,
		content: contentSvc,
	}
}

func (s *Service) CreateSoloGame(ctx context.Context, userID, startSlug, targetSlug, displayName string) (*State, error) {
	if s == nil {
		return nil, fmt.Errorf("nil service")
	}
	if startSlug == "" || targetSlug == "" {
		return nil, fmt.Errorf("start and target slugs are required")
	}

	if _, err := s.content.GetArticle(ctx, startSlug); err != nil {
		return nil, fmt.Errorf("fetch start article: %w", err)
	}
	if _, err := s.content.GetArticle(ctx, targetSlug); err != nil {
		return nil, fmt.Errorf("fetch target article: %w", err)
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var gameID int64
	const insertGame = `
INSERT INTO games (lobby_id, start_article_slug, target_article_slug, status, mode, started_at)
VALUES (NULL, $1, $2, 'active', 'time', now())
RETURNING id`
	if err := tx.QueryRow(ctx, insertGame, startSlug, targetSlug).Scan(&gameID); err != nil {
		return nil, err
	}

	const insertPlayer = `
INSERT INTO game_players (game_id, user_id, display_name, current_article_slug, clicks, finished, finish_time_ms)
VALUES ($1, $2, $3, $4, 0, FALSE, NULL)
RETURNING id, clicks`

	var playerID int64
	var clicks int

	var dbUserID any
	if userID != "" {
		dbUserID = userID
	} else {
		dbUserID = nil
	}

	if err := tx.QueryRow(ctx, insertPlayer, gameID, dbUserID, displayName, startSlug).Scan(&playerID, &clicks); err != nil {
		return nil, err
	}

	const insertPath = `
INSERT INTO game_paths (game_id, player_id, step_index, article_slug, visited_at)
VALUES ($1, $2, $3, $4, now())`
	if _, err := tx.Exec(ctx, insertPath, gameID, playerID, 0, startSlug); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return s.GetState(ctx, gameID)
}

func (s *Service) GetOrCreateDailyChallenge(ctx context.Context, now time.Time) (*DailyChallenge, error) {
	if s == nil {
		return nil, fmt.Errorf("nil service")
	}
	if s.pool == nil {
		return nil, fmt.Errorf("database not configured")
	}

	y, m, d := now.UTC().Date()
	day := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)

	const selectChallenge = `
SELECT challenge_date, start_article_slug, target_article_slug
FROM daily_challenges
WHERE challenge_date = $1
LIMIT 1
`

	var ch DailyChallenge
	var challengeDate time.Time

	err := s.pool.QueryRow(ctx, selectChallenge, day).Scan(&challengeDate, &ch.StartArticleSlug, &ch.TargetArticleSlug)
	if err == nil {
		ch.Date = challengeDate
		return &ch, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	const randomArticles = `
SELECT a.slug
FROM articles a
ORDER BY random()
LIMIT 2
`

	rows, err := s.pool.Query(ctx, randomArticles)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var slugs []string
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			return nil, err
		}
		slugs = append(slugs, slug)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(slugs) < 2 {
		fallback := []string{"Albert_Einstein", "Quantum_mechanics"}
		for _, fs := range fallback {
			if _, err := s.content.GetArticle(ctx, fs); err != nil {
				return nil, fmt.Errorf("fetch fallback article %s: %w", fs, err)
			}
		}
		return &DailyChallenge{
			Date:              day,
			StartArticleSlug:  fallback[0],
			TargetArticleSlug: fallback[1],
		}, nil
	}

	const insertChallenge = `
INSERT INTO daily_challenges (challenge_date, start_article_slug, target_article_slug)
VALUES ($1, $2, $3)
ON CONFLICT (challenge_date) DO NOTHING
`

	if _, err := s.pool.Exec(ctx, insertChallenge, day, slugs[0], slugs[1]); err != nil {
		return nil, err
	}

	if err := s.pool.QueryRow(ctx, selectChallenge, day).Scan(&challengeDate, &ch.StartArticleSlug, &ch.TargetArticleSlug); err != nil {
		return nil, err
	}

	ch.Date = challengeDate
	return &ch, nil
}

func (s *Service) GetState(ctx context.Context, gameID int64) (*State, error) {
	if s == nil {
		return nil, fmt.Errorf("nil service")
	}

	const selectGameAndPlayer = `
SELECT
    g.id,
    COALESCE(g.lobby_id, 0),
    g.start_article_slug,
    g.target_article_slug,
    g.status,
    g.started_at,
    g.ended_at,
    p.id,
    COALESCE(p.display_name, ''),
    COALESCE(p.current_article_slug, ''),
    p.clicks,
    p.finished,
    COALESCE(p.finish_time_ms, 0)
FROM games g
JOIN game_players p ON p.game_id = g.id
WHERE g.id = $1
LIMIT 1`
	row := s.pool.QueryRow(ctx, selectGameAndPlayer, gameID)

	var st State
	var player PlayerState
	if err := row.Scan(
		&st.ID,
		&st.LobbyID,
		&st.StartArticleSlug,
		&st.TargetArticleSlug,
		&st.Status,
		&st.StartedAt,
		&st.EndedAt,
		&player.ID,
		&player.DisplayName,
		&player.CurrentArticleSlug,
		&player.Clicks,
		&player.Finished,
		&player.FinishTimeMs,
	); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	st.Player = player

	const selectPath = `
SELECT step_index, article_slug, visited_at
FROM game_paths
WHERE game_id = $1 AND player_id = $2
ORDER BY step_index ASC`
	rows, err := s.pool.Query(ctx, selectPath, st.ID, player.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var path []PathStep
	for rows.Next() {
		var step PathStep
		if err := rows.Scan(&step.StepIndex, &step.ArticleSlug, &step.VisitedAt); err != nil {
			return nil, err
		}
		path = append(path, step)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	st.Path = path
	return &st, nil
}

func (s *Service) Move(ctx context.Context, gameID int64, nextSlug string) (*State, error) {
	if s == nil {
		return nil, fmt.Errorf("nil service")
	}
	if nextSlug == "" {
		return nil, fmt.Errorf("next slug is required")
	}

	const selectPlayer = `
SELECT
    p.id,
    COALESCE(p.current_article_slug, ''),
    p.clicks,
    p.finished,
    g.status
FROM game_players p
JOIN games g ON g.id = p.game_id
WHERE g.id = $1
LIMIT 1`
	row := s.pool.QueryRow(ctx, selectPlayer, gameID)

	var playerID int64
	var currentSlug string
	var clicks int
	var finished bool
	var status string

	if err := row.Scan(&playerID, &currentSlug, &clicks, &finished, &status); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	if finished || status != "active" {
		return nil, ErrAlreadyFinished
	}

	article, err := s.content.GetArticle(ctx, currentSlug)
	if err != nil {
		return nil, fmt.Errorf("load current article: %w", err)
	}

	if !linkExists(article, nextSlug) {
		return nil, ErrInvalidMove
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	const updatePlayer = `
UPDATE game_players
SET current_article_slug = $1,
    clicks = $2
WHERE id = $3`
	if _, err := tx.Exec(ctx, updatePlayer, nextSlug, clicks+1, playerID); err != nil {
		return nil, err
	}

	const insertPath = `
INSERT INTO game_paths (game_id, player_id, step_index, article_slug, visited_at)
VALUES ($1, $2, $3, $4, now())`
	if _, err := tx.Exec(ctx, insertPath, gameID, playerID, clicks+1, nextSlug); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return s.GetState(ctx, gameID)
}

func (s *Service) Finish(ctx context.Context, gameID int64) (*State, error) {
	if s == nil {
		return nil, fmt.Errorf("nil service")
	}

	const selectGame = `
SELECT started_at, status
FROM games
WHERE id = $1`
	var startedAt time.Time
	var status string
	if err := s.pool.QueryRow(ctx, selectGame, gameID).Scan(&startedAt, &status); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	if status != "active" {
		return nil, ErrAlreadyFinished
	}

	elapsed := time.Since(startedAt).Milliseconds()

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	const updateGame = `
UPDATE games
SET status = 'completed',
    ended_at = now()
WHERE id = $1`
	if _, err := tx.Exec(ctx, updateGame, gameID); err != nil {
		return nil, err
	}

	const updatePlayers = `
UPDATE game_players
SET finished = TRUE,
    finish_time_ms = $2
WHERE game_id = $1`
	if _, err := tx.Exec(ctx, updatePlayers, gameID, elapsed); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return s.GetState(ctx, gameID)
}

func linkExists(article *scraper.Article, nextSlug string) bool {
	if article == nil {
		return false
	}
	for _, l := range article.Links {
		if l.ID == nextSlug {
			return true
		}
	}
	return false
}

CREATE TABLE IF NOT EXISTS games (
    id BIGSERIAL PRIMARY KEY,
    lobby_id BIGINT,
    start_article_slug TEXT NOT NULL REFERENCES articles (slug),
    target_article_slug TEXT NOT NULL REFERENCES articles (slug),
    status TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'time',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS game_players (
    id BIGSERIAL PRIMARY KEY,
    game_id BIGINT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    user_id TEXT,
    display_name TEXT,
    current_article_slug TEXT,
    clicks INT NOT NULL DEFAULT 0,
    finished BOOLEAN NOT NULL DEFAULT FALSE,
    finish_time_ms BIGINT
);

CREATE TABLE IF NOT EXISTS game_paths (
    id BIGSERIAL PRIMARY KEY,
    game_id BIGINT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
    player_id BIGINT NOT NULL REFERENCES game_players (id) ON DELETE CASCADE,
    step_index INT NOT NULL,
    article_slug TEXT NOT NULL,
    visited_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_game_players_game_id ON game_players (game_id);
CREATE INDEX IF NOT EXISTS idx_game_players_user_id ON game_players (user_id);
CREATE INDEX IF NOT EXISTS idx_game_paths_game_player ON game_paths (game_id, player_id);

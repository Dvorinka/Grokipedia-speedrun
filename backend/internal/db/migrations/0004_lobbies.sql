CREATE TABLE IF NOT EXISTS lobbies (
    id BIGSERIAL PRIMARY KEY,
    owner_user_id BIGINT REFERENCES users (id) ON DELETE SET NULL,
    code TEXT NOT NULL UNIQUE,
    is_private BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'open',
    mode TEXT NOT NULL DEFAULT 'time',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS lobby_members (
    id BIGSERIAL PRIMARY KEY,
    lobby_id BIGINT NOT NULL REFERENCES lobbies (id) ON DELETE CASCADE,
    user_id BIGINT REFERENCES users (id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'player',
    ready BOOLEAN NOT NULL DEFAULT FALSE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    left_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_lobbies_status ON lobbies (status);
CREATE INDEX IF NOT EXISTS idx_lobby_members_lobby_id ON lobby_members (lobby_id);
CREATE INDEX IF NOT EXISTS idx_lobby_members_user_id ON lobby_members (user_id);

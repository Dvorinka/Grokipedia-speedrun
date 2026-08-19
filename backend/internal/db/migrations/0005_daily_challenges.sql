CREATE TABLE IF NOT EXISTS daily_challenges (
    id BIGSERIAL PRIMARY KEY,
    challenge_date DATE NOT NULL UNIQUE,
    start_article_slug TEXT NOT NULL REFERENCES articles (slug),
    target_article_slug TEXT NOT NULL REFERENCES articles (slug),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_daily_challenges_date ON daily_challenges (challenge_date);

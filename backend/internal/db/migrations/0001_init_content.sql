-- Initial content schema for Grokipedia articles and links

CREATE TABLE IF NOT EXISTS articles (
    slug TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    url   TEXT NOT NULL,
    summary TEXT,
    raw_html TEXT,
    last_scraped_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS article_links (
    from_slug TEXT NOT NULL,
    to_slug   TEXT NOT NULL,
    to_title  TEXT NOT NULL,
    to_url    TEXT NOT NULL,
    position  INT NOT NULL,
    PRIMARY KEY (from_slug, position)
);

CREATE INDEX IF NOT EXISTS idx_article_links_from_slug ON article_links (from_slug);

CREATE TABLE IF NOT EXISTS scrape_jobs (
    id BIGSERIAL PRIMARY KEY,
    type TEXT NOT NULL,
    payload JSONB NOT NULL,
    status TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

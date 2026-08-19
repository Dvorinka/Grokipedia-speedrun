package content

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"grokipedia-backend/internal/scraper"
)

type PostgresRepository struct {
	pool *pgxpool.Pool
}

func NewPostgresRepository(pool *pgxpool.Pool) Repository {
	return &PostgresRepository{pool: pool}
}

func (r *PostgresRepository) GetArticle(ctx context.Context, slug string) (*scraper.Article, time.Time, error) {
	const articleQuery = `
SELECT slug, title, url, summary, raw_html, last_scraped_at
FROM articles
WHERE slug = $1
`

	var (
		foundSlug     string
		title         string
		urlStr        string
		summary       string
		rawHTML       string
		lastScrapedAt time.Time
	)

	err := r.pool.QueryRow(ctx, articleQuery, slug).Scan(&foundSlug, &title, &urlStr, &summary, &rawHTML, &lastScrapedAt)
	if err != nil {
		if err == pgx.ErrNoRows {
			return nil, time.Time{}, nil
		}
		return nil, time.Time{}, err
	}

	if rawHTML == "" {
		return nil, time.Time{}, nil
	}

	const linksQuery = `
SELECT to_slug, to_title, to_url, position
FROM article_links
WHERE from_slug = $1
ORDER BY position ASC
`

	rows, err := r.pool.Query(ctx, linksQuery, slug)
	if err != nil {
		return nil, time.Time{}, err
	}
	defer rows.Close()

	var links []scraper.ArticleLink
	for rows.Next() {
		var (
			toSlug   string
			toTitle  string
			toURL    string
			position int
		)
		if err := rows.Scan(&toSlug, &toTitle, &toURL, &position); err != nil {
			return nil, time.Time{}, err
		}

		links = append(links, scraper.ArticleLink{
			ID:    toSlug,
			Title: toTitle,
			URL:   toURL,
		})
	}

	if err := rows.Err(); err != nil {
		return nil, time.Time{}, err
	}

	article := &scraper.Article{
		ID:          foundSlug,
		URL:         urlStr,
		Title:       title,
		Description: summary,
		Summary:     summary,
		Content:     rawHTML,
		Links:       links,
	}

	return article, lastScrapedAt, nil
}

func (r *PostgresRepository) SaveArticle(ctx context.Context, article *scraper.Article, scrapedAt time.Time) error {
	if article == nil {
		return nil
	}

	const upsertArticle = `
INSERT INTO articles (slug, title, url, summary, raw_html, last_scraped_at)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (slug) DO UPDATE
SET title = EXCLUDED.title,
    url = EXCLUDED.url,
    summary = EXCLUDED.summary,
    raw_html = EXCLUDED.raw_html,
    last_scraped_at = EXCLUDED.last_scraped_at
`

	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	summary := article.Summary
	if summary == "" {
		summary = article.Description
	}

	if _, err := tx.Exec(ctx, upsertArticle,
		article.ID,
		article.Title,
		article.URL,
		summary,
		article.Content,
		scrapedAt,
	); err != nil {
		return err
	}

	const deleteLinks = `DELETE FROM article_links WHERE from_slug = $1`

	if _, err := tx.Exec(ctx, deleteLinks, article.ID); err != nil {
		return err
	}

	const insertLink = `
INSERT INTO article_links (from_slug, to_slug, to_title, to_url, position)
VALUES ($1, $2, $3, $4, $5)
`

	for i, link := range article.Links {
		if _, err := tx.Exec(ctx, insertLink,
			article.ID,
			link.ID,
			link.Title,
			link.URL,
			i,
		); err != nil {
			return err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}

	return nil
}

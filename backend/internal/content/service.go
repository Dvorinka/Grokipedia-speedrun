package content

import (
	"context"
	"time"

	"grokipedia-backend/internal/scraper"
)

type Repository interface {
	GetArticle(ctx context.Context, slug string) (*scraper.Article, time.Time, error)
	SaveArticle(ctx context.Context, article *scraper.Article, scrapedAt time.Time) error
}

// Cache is a high-level cache interface used by the content service.
// A Redis-backed implementation lives in redis_cache.go.
type Cache interface {
	GetArticle(ctx context.Context, slug string) (*scraper.Article, error)
	SetArticle(ctx context.Context, slug string, article *scraper.Article, ttl time.Duration) error
	GetSearchResults(ctx context.Context, q string) ([]scraper.SearchResult, error)
	SetSearchResults(ctx context.Context, q string, results []scraper.SearchResult, ttl time.Duration) error
}

type Service struct {
	repo       Repository
	cache      Cache
	scraper    *scraper.Client
	articleTTL time.Duration
	searchTTL  time.Duration
}

func NewService(scraperClient *scraper.Client, repo Repository, cache Cache, articleTTL, searchTTL time.Duration) *Service {
	return &Service{
		repo:       repo,
		cache:      cache,
		scraper:    scraperClient,
		articleTTL: articleTTL,
		searchTTL:  searchTTL,
	}
}

func (s *Service) Search(ctx context.Context, q string) ([]scraper.SearchResult, error) {
	if s.cache != nil {
		if cached, err := s.cache.GetSearchResults(ctx, q); err == nil && cached != nil {
			return cached, nil
		}
	}

	results, err := s.scraper.Search(ctx, q)
	if err != nil {
		return nil, err
	}

	filtered := make([]scraper.SearchResult, 0, len(results))
	for _, r := range results {
		if r.ID == "" {
			continue
		}

		article, err := s.GetArticle(ctx, r.ID)
		if err != nil || article == nil {
			continue
		}
		if len(article.Links) == 0 {
			continue
		}

		filtered = append(filtered, r)
	}

	if s.cache != nil && len(filtered) > 0 {
		_ = s.cache.SetSearchResults(ctx, q, filtered, s.searchTTL)
	}

	return filtered, nil
}

func (s *Service) GetArticle(ctx context.Context, slug string) (*scraper.Article, error) {
	now := time.Now()

	if s.cache != nil {
		if cached, err := s.cache.GetArticle(ctx, slug); err == nil && cached != nil {
			return cached, nil
		}
	}

	if s.repo != nil {
		article, lastScrapedAt, err := s.repo.GetArticle(ctx, slug)
		if err == nil && article != nil && !lastScrapedAt.IsZero() && now.Sub(lastScrapedAt) < s.articleTTL {
			// Backfill cache with remaining TTL.
			if s.cache != nil {
				remaining := s.articleTTL - now.Sub(lastScrapedAt)
				if remaining > 0 {
					_ = s.cache.SetArticle(ctx, slug, article, remaining)
				}
			}
			return article, nil
		}
	}

	article, err := s.scraper.FetchArticle(ctx, slug)
	if err != nil {
		return nil, err
	}

	if s.repo != nil {
		_ = s.repo.SaveArticle(ctx, article, now)
	}

	if s.cache != nil {
		_ = s.cache.SetArticle(ctx, slug, article, s.articleTTL)
	}

	return article, nil
}

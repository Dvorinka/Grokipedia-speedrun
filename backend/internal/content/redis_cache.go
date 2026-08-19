package content

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"

	"grokipedia-backend/internal/scraper"
)

// RedisCache implements Cache using Redis as a backing store.
type RedisCache struct {
	client *redis.Client
}

// NewRedisCache constructs a Redis-backed Cache from a connection string.
// The addr can be in "host:port" form or a redis:// URL.
func NewRedisCache(addr string) Cache {
	if addr == "" {
		return nil
	}

	// Try as redis:// URL first; fall back to plain host:port.
	opt, err := redis.ParseURL(addr)
	var client *redis.Client
	if err == nil {
		client = redis.NewClient(opt)
	} else {
		client = redis.NewClient(&redis.Options{Addr: addr})
	}

	return &RedisCache{client: client}
}

func (c *RedisCache) GetArticle(ctx context.Context, slug string) (*scraper.Article, error) {
	if c == nil || c.client == nil || slug == "" {
		return nil, nil
	}

	key := "article:" + slug
	data, err := c.client.Get(ctx, key).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, nil
		}
		return nil, err
	}

	var article scraper.Article
	if err := json.Unmarshal(data, &article); err != nil {
		return nil, err
	}

	return &article, nil
}

func (c *RedisCache) SetArticle(ctx context.Context, slug string, article *scraper.Article, ttl time.Duration) error {
	if c == nil || c.client == nil || slug == "" || article == nil {
		return nil
	}

	payload, err := json.Marshal(article)
	if err != nil {
		return err
	}

	key := "article:" + slug
	return c.client.Set(ctx, key, payload, ttl).Err()
}

func (c *RedisCache) GetSearchResults(ctx context.Context, q string) ([]scraper.SearchResult, error) {
	if c == nil || c.client == nil || q == "" {
		return nil, nil
	}

	key := "search:" + q
	data, err := c.client.Get(ctx, key).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, nil
		}
		return nil, err
	}

	var results []scraper.SearchResult
	if err := json.Unmarshal(data, &results); err != nil {
		return nil, err
	}

	return results, nil
}

func (c *RedisCache) SetSearchResults(ctx context.Context, q string, results []scraper.SearchResult, ttl time.Duration) error {
	if c == nil || c.client == nil || q == "" || len(results) == 0 {
		return nil
	}

	payload, err := json.Marshal(results)
	if err != nil {
		return err
	}

	key := "search:" + q
	return c.client.Set(ctx, key, payload, ttl).Err()
}

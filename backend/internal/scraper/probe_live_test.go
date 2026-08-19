//go:build live

// Live network probes against grokipedia.com. Excluded from the default
// test run and CI. Run with: go test -tags=live ./internal/scraper/

package scraper

import (
	"context"
	"testing"
	"time"
)

func TestProbeLiveArticle(t *testing.T) {
	c := NewClient("https://grokipedia.com", 30*time.Second)
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	a, err := c.FetchArticle(ctx, "Albert_Einstein")
	if err != nil {
		t.Fatalf("FetchArticle: %v", err)
	}
	if a.Title == "" {
		t.Fatal("empty title")
	}
	t.Logf("title=%q links=%d contentLen=%d", a.Title, len(a.Links), len(a.Content))
	if len(a.Links) == 0 {
		t.Fatal("expected non-zero links")
	}
}

func TestProbeLiveSearch(t *testing.T) {
	c := NewClient("https://grokipedia.com", 20*time.Second)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	results, err := c.Search(ctx, "Albert")
	if err != nil {
		t.Fatalf("Search: %v", err)
	}
	if len(results) == 0 {
		t.Fatal("expected non-zero search results")
	}
	t.Logf("results=%d first=%q", len(results), results[0].Title)
}

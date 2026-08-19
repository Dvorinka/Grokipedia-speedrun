package scraper

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"
	"github.com/chromedp/chromedp"
)

func (c *Client) Search(ctx context.Context, query string) ([]SearchResult, error) {
	if strings.TrimSpace(query) == "" {
		return nil, fmt.Errorf("empty search query")
	}

	// Prefer the fast Grokipedia JSON typeahead API first. This gives
	// partial matches quickly without needing to parse or render HTML.
	if typeaheadResults, err := c.searchTypeahead(ctx, query); err == nil && len(typeaheadResults) > 0 {
		return typeaheadResults, nil
	}

	// If typeahead fails or returns no usable results, fall back to the
	// existing HTML + headless scraping pipeline.
	// First, try the cheap static HTML parse. Grokipedia's search page may
	// render results client-side, in which case this will return zero
	// results but not an error.
	results, err := c.searchStatic(ctx, query)
	if err == nil && len(results) > 0 {
		return results, nil
	}

	// Fall back to a headless browser search that can see the JS-rendered
	// results, mirroring the behavior from the standalone scraper.
	headlessResults, errHeadless := c.searchHeadless(ctx, query)
	if errHeadless != nil {
		if err != nil {
			return nil, fmt.Errorf("static search failed (%v); headless search failed: %w", err, errHeadless)
		}
		return nil, errHeadless
	}

	return headlessResults, nil
}

func (c *Client) searchStatic(ctx context.Context, query string) ([]SearchResult, error) {
	params := url.Values{}
	params.Set("q", query)

	resp, err := c.get(ctx, "/search", params)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("unexpected status code %d", resp.StatusCode)
	}

	return parseSearchResults(resp.Body, c.baseURL)
}

func parseSearchResults(r io.Reader, base *url.URL) ([]SearchResult, error) {
	doc, err := goquery.NewDocumentFromReader(r)
	if err != nil {
		return nil, err
	}

	var results []SearchResult

	doc.Find("main .rounded-md.p-2").Each(func(_ int, sel *goquery.Selection) {
		title := strings.TrimSpace(sel.Find("span").Last().Text())
		if title == "" {
			return
		}

		href := ""
		if linkSel := sel.Find("a[href^='/page/']").First(); linkSel.Length() > 0 {
			if v, ok := linkSel.Attr("href"); ok {
				href = v
			}
		}

		if href == "" {
			slug := strings.ReplaceAll(title, " ", "_")
			href = "/page/" + slug
		}

		u := *base
		u.Path = href

		id := extractSlugFromPath(u.Path)

		snippet := ""
		sel.Find("p").Each(func(_ int, p *goquery.Selection) {
			if snippet != "" {
				return
			}
			text := strings.TrimSpace(p.Text())
			if text == "" || len(text) <= 20 {
				return
			}
			if len(text) > 200 {
				text = text[:200]
			}
			snippet = text
		})
		if snippet == "" {
			snippet = "No description available"
		}

		results = append(results, SearchResult{
			ID:      id,
			Title:   title,
			URL:     u.String(),
			Snippet: snippet,
		})
	})

	return results, nil
}

type typeaheadResult struct {
	Slug    string `json:"slug"`
	Title   string `json:"title"`
	Snippet string `json:"snippet"`
}

type typeaheadResponse struct {
	Results []typeaheadResult `json:"results"`
}

// searchTypeahead queries Grokipedia's JSON typeahead API for fast partial
// matches and adapts the response into our SearchResult type.
func (c *Client) searchTypeahead(ctx context.Context, query string) ([]SearchResult, error) {
	params := url.Values{}
	params.Set("query", query)
	params.Set("limit", "20")

	resp, err := c.get(ctx, "/api/typeahead", params)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("typeahead unexpected status code %d", resp.StatusCode)
	}

	var payload typeaheadResponse
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode typeahead response: %w", err)
	}

	if len(payload.Results) == 0 {
		return []SearchResult{}, nil
	}

	out := make([]SearchResult, 0, len(payload.Results))
	for _, r := range payload.Results {
		slug := strings.TrimSpace(r.Slug)
		title := strings.TrimSpace(r.Title)
		if slug == "" || title == "" {
			continue
		}

		u := *c.baseURL
		u.Path = "/page/" + slug
		id := extractSlugFromPath(u.Path)
		out = append(out, SearchResult{
			ID:      id,
			Title:   title,
			URL:     u.String(),
			Snippet: strings.TrimSpace(r.Snippet),
		})
	}

	return out, nil
}

type chromedpResult struct {
	Title   string `json:"title"`
	Slug    string `json:"slug"`
	Snippet string `json:"snippet"`
}

func (c *Client) searchHeadless(ctx context.Context, query string) ([]SearchResult, error) {
	baseURL := *c.baseURL
	baseURL.Path = "/search"
	q := baseURL.Query()
	q.Set("q", query)
	baseURL.RawQuery = q.Encode()
	searchURL := baseURL.String()

	opts := append(chromedp.DefaultExecAllocatorOptions[:],
		chromedp.Flag("headless", true),
		chromedp.Flag("disable-gpu", true),
		chromedp.Flag("no-sandbox", true),
		chromedp.Flag("disable-dev-shm-usage", true),
	)

	allocCtx, cancel := chromedp.NewExecAllocator(ctx, opts...)
	defer cancel()

	browserCtx, cancel := chromedp.NewContext(allocCtx)
	defer cancel()

	browserCtx, cancel = context.WithTimeout(browserCtx, 30*time.Second)
	defer cancel()

	var rawResults []chromedpResult

	script := `(function() {
		const results = [];
		const seen = new Set();
		const items = document.querySelectorAll('main div.cursor-pointer');

		items.forEach(item => {
			const titleSpan = item.querySelector('span.line-clamp-1 span');
			if (!titleSpan) return;

			const title = titleSpan.textContent.trim();
			if (!title || seen.has(title)) return;
			seen.add(title);

			const slug = title.replace(/ /g, '_');

			let snippet = "";
			const paragraphs = item.querySelectorAll('p');
			for (let i = 0; i < paragraphs.length; i++) {
				const text = (paragraphs[i].textContent || "").trim();
				if (text && text.length > 20) {
					snippet = text.substring(0, 200);
					break;
				}
			}
			if (!snippet) {
				snippet = "No description available";
			}

			results.push({ title: title, slug: slug, snippet: snippet });
		});

		return results.slice(0, 20);
	})();`

	if err := chromedp.Run(
		browserCtx,
		chromedp.Navigate(searchURL),
		chromedp.WaitVisible(`main`, chromedp.ByQuery),
		chromedp.Sleep(3*time.Second),
		chromedp.Evaluate(script, &rawResults),
	); err != nil {
		return nil, fmt.Errorf("headless search failed: %w", err)
	}

	var out []SearchResult
	for _, r := range rawResults {
		slug := r.Slug
		if slug == "" {
			slug = strings.ReplaceAll(r.Title, " ", "_")
		}

		u := *c.baseURL
		u.Path = "/page/" + slug

		id := extractSlugFromPath(u.Path)
		out = append(out, SearchResult{
			ID:      id,
			Title:   r.Title,
			URL:     u.String(),
			Snippet: r.Snippet,
		})
	}

	return out, nil
}

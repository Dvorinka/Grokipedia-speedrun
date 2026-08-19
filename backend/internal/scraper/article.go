package scraper

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/PuerkitoBio/goquery"
	"github.com/chromedp/chromedp"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
	"golang.org/x/text/unicode/norm"
)

var articleMarkdown = goldmark.New(
	goldmark.WithExtensions(extension.GFM),
	goldmark.WithParserOptions(
		parser.WithAutoHeadingID(),
	),
)

// stripInfobox removes Grokipedia infobox blocks delimited by
// <!--Infobox Start ...--> and <!--Infobox End-->. These contain
// pipe-delimited metadata that is not a valid Markdown table.
func stripInfobox(content string) string {
	for {
		start := strings.Index(content, "<!--Infobox Start")
		if start == -1 {
			return content
		}
		end := strings.Index(content[start:], "<!--Infobox End-->")
		if end == -1 {
			return content
		}
		end += start + len("<!--Infobox End-->")
		content = content[:start] + content[end:]
	}
}

func renderArticleContent(content string) string {
	content = strings.TrimSpace(content)
	if content == "" {
		return ""
	}

	// Grokipedia's JSON page API sometimes prefixes article content with a
	// plain text line "Article content" before the real Markdown sections.
	// Strip that so the rendered HTML starts at the first heading/paragraph
	// like the live Grokipedia page.
	lines := strings.Split(content, "\n")
	idx := 0
	for idx < len(lines) && strings.TrimSpace(lines[idx]) == "" {
		idx++
	}
	if idx < len(lines) && strings.TrimSpace(lines[idx]) == "Article content" {
		idx++
	}
	if idx > 0 && idx <= len(lines) {
		content = strings.Join(lines[idx:], "\n")
	}

	// Grokipedia wraps infobox-like metadata in HTML comment markers
	// (<!--Infobox Start ...--> ... <!--Infobox End-->). The pipe-delimited
	// fields inside are not a real table, so goldmark renders them as an
	// ugly paragraph. Strip the whole block before rendering.
	content = stripInfobox(content)

	// Normalize Unicode so that special letter-like symbols (for example
	// mathematical italic letters or the Planck constant symbol) are converted
	// to their plain equivalents. This keeps equations readable and copyable
	// without introducing a full math renderer.
	content = norm.NFKC.String(content)

	var buf bytes.Buffer
	if err := articleMarkdown.Convert([]byte(content), &buf); err != nil {
		return ""
	}

	return buf.String()
}

func (c *Client) FetchArticle(ctx context.Context, slug string) (*Article, error) {
	// Prefer the fast Grokipedia JSON page API first. This gives us
	// structured content and metadata without needing to render HTML.
	if apiArticle, err := c.fetchArticleAPI(ctx, slug); err == nil && apiArticle != nil && apiArticle.Title != "" {
		return apiArticle, nil
	}

	// If the JSON API fails or returns unusable data, fall back to the
	// existing HTML parsing pipeline, and finally to the headless
	// renderer as a last resort.
	path := "/page/" + slug

	resp, err := c.get(ctx, path, nil)
	if err == nil {
		defer resp.Body.Close()
		if resp.StatusCode == http.StatusOK {
			article, parseErr := parseArticle(resp.Body, slug, c.baseURL)
			if parseErr == nil && article != nil && article.Title != "" {
				return article, nil
			}
		}
	}

	return c.fetchArticleHeadless(ctx, slug)
}

func parseArticle(r io.Reader, slug string, base *url.URL) (*Article, error) {
	doc, err := goquery.NewDocumentFromReader(r)
	if err != nil {
		return nil, err
	}

	canonicalURL := strings.TrimSpace(doc.Find("meta[itemprop='url']").AttrOr("content", ""))
	if canonicalURL == "" && base != nil {
		u := *base
		u.Path = "/page/" + slug
		canonicalURL = u.String()
	}

	id := slug
	if canonicalURL != "" {
		if parsed, err := url.Parse(canonicalURL); err == nil {
			if s := extractSlugFromPath(parsed.Path); s != "" {
				id = s
			}
		}
	}

	title := strings.TrimSpace(doc.Find("meta[itemprop='headline']").AttrOr("content", ""))
	if title == "" {
		title = strings.TrimSpace(doc.Find("h1").First().Text())
	}

	description := strings.TrimSpace(doc.Find("meta[itemprop='description']").AttrOr("content", ""))

	var contentParts []string
	lastLine := ""
	summary := ""

	addContent := func(sel *goquery.Selection, candidateForSummary bool) {
		clean := sel.Clone()
		clean.Find("button, svg, style, script").Remove()

		text := strings.TrimSpace(clean.Text())
		if text == "" {
			return
		}

		text = strings.Join(strings.Fields(text), " ")
		if utf8.RuneCountInString(text) < 3 {
			return
		}

		if text == lastLine {
			return
		}

		contentParts = append(contentParts, text)
		lastLine = text

		if candidateForSummary && summary == "" && utf8.RuneCountInString(text) > 50 {
			summary = text
		}
	}

	processContent := func(root *goquery.Selection) {
		root.Find("*").Each(func(_ int, s *goquery.Selection) {
			nodeName := goquery.NodeName(s)

			switch nodeName {
			case "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "p", "li":
				addContent(s, nodeName == "p" || nodeName == "blockquote")
			case "span":
				classAttr, _ := s.Attr("class")
				if strings.Contains(classAttr, "katex") || strings.Contains(classAttr, "sr-only") {
					return
				}

				if strings.Contains(classAttr, "break-words") || strings.Contains(classAttr, "leading-7") {
					addContent(s, true)
				}
			}
		})
	}

	articleRoot := doc.Find("article")
	if articleRoot.Length() == 0 {
		articleRoot = doc.Find("main")
	}
	if articleRoot.Length() > 0 {
		processContent(articleRoot)
	} else {
		processContent(doc.Selection)
	}

	content := strings.Join(contentParts, "\n\n")

	if summary == "" {
		if desc, ok := doc.Find(`meta[name="description"]`).Attr("content"); ok {
			desc = strings.TrimSpace(desc)
			if desc != "" {
				summary = desc
			}
		}
	}

	if summary == "" {
		if ogDesc, ok := doc.Find(`meta[property="og:description"]`).Attr("content"); ok {
			ogDesc = strings.TrimSpace(ogDesc)
			if ogDesc != "" {
				summary = ogDesc
			}
		}
	}

	if summary == "" {
		summary = description
	}

	if description == "" {
		description = summary
	}

	lastUpdated := strings.TrimSpace(doc.Find(`meta[property="article:modified_time"]`).AttrOr("content", ""))
	var categories []string
	doc.Find(".categories a, .category a").Each(func(_ int, s *goquery.Selection) {
		category := strings.TrimSpace(s.Text())
		if category != "" {
			categories = append(categories, category)
		}
	})

	// Grokipedia's article body lives inside <article> (server-rendered,
	// no itemprop attributes). Scope link extraction to the article body,
	// falling back to <main> then the whole document.
	linkRoot := doc.Find("article")
	if linkRoot.Length() == 0 {
		linkRoot = doc.Find("main")
	}
	if linkRoot.Length() == 0 {
		linkRoot = doc.Selection
	}

	var links []ArticleLink
	seenLinks := make(map[string]bool)
	linkRoot.Find("a[href^='/page/']").Each(func(_ int, sel *goquery.Selection) {
		href, ok := sel.Attr("href")
		if !ok || href == "" {
			return
		}

		u := *base
		u.Path = href

		linkID := extractSlugFromPath(u.Path)
		if linkID == "" || seenLinks[linkID] {
			return
		}
		seenLinks[linkID] = true

		text := strings.TrimSpace(sel.Text())

		links = append(links, ArticleLink{
			ID:    linkID,
			Title: text,
			URL:   u.String(),
		})
	})

	article := &Article{
		ID:          id,
		URL:         canonicalURL,
		Title:       title,
		Description: description,
		Content:     content,
		Summary:     summary,
		Categories:  categories,
		LastUpdated: lastUpdated,
		Links:       links,
	}

	return article, nil
}

type pageMetadata struct {
	Categories   []string `json:"categories"`
	LastModified int64    `json:"lastModified"`
}

type pagePayload struct {
	Slug        string       `json:"slug"`
	Title       string       `json:"title"`
	Content     string       `json:"content"`
	Description string       `json:"description"`
	Metadata    pageMetadata `json:"metadata"`
}

type pageResponse struct {
	Page  pagePayload `json:"page"`
	Found bool        `json:"found"`
}

// fetchArticleAPI fetches a Grokipedia article from the JSON page-preview API
// and adapts it to the Article type used by the rest of the service. The
// page-preview endpoint returns the article's Markdown content plus metadata
// without requiring a headless browser.
func (c *Client) fetchArticleAPI(ctx context.Context, slug string) (*Article, error) {
	params := url.Values{}
	params.Set("slug", slug)

	resp, err := c.get(ctx, "/api/page-preview", params)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("page API unexpected status code %d", resp.StatusCode)
	}

	var payload pageResponse
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode page API response: %w", err)
	}

	if !payload.Found || payload.Page.Title == "" {
		return nil, fmt.Errorf("page not found or missing title")
	}

	p := payload.Page
	id := strings.TrimSpace(p.Slug)
	if id == "" {
		id = slug
	}

	canonical := *c.baseURL
	canonical.Path = "/page/" + id
	canonicalURL := canonical.String()

	var lastUpdated string
	if p.Metadata.LastModified > 0 {
		lastUpdated = time.Unix(p.Metadata.LastModified, 0).UTC().Format(time.RFC3339)
	}

	links := extractArticleLinksFromContent(p.Content, c.baseURL)

	article := &Article{
		ID:          id,
		URL:         canonicalURL,
		Title:       strings.TrimSpace(p.Title),
		Description: strings.TrimSpace(p.Description),
		Content:     renderArticleContent(p.Content),
		Summary:     strings.TrimSpace(p.Description),
		Categories:  p.Metadata.Categories,
		LastUpdated: lastUpdated,
		Links:       links,
	}

	return article, nil
}

// extractArticleLinksFromContent scans Grokipedia's Markdown-like article
// content and extracts links that point to other Grokipedia articles under
// the /page/ path.
func extractArticleLinksFromContent(content string, base *url.URL) []ArticleLink {
	if strings.TrimSpace(content) == "" || base == nil {
		return nil
	}

	// Simple scan for Markdown links of the form [text](href).
	// We keep parsing logic straightforward to avoid pulling in a full
	// Markdown parser.
	type link struct {
		Text string
		Href string
	}

	var links []ArticleLink
	seen := make(map[string]bool)

	for {
		start := strings.Index(content, "[")
		if start == -1 {
			break
		}
		endText := strings.Index(content[start+1:], "]")
		if endText == -1 {
			break
		}
		endText += start + 1
		if endText+1 >= len(content) || content[endText+1] != '(' {
			content = content[endText+1:]
			continue
		}
		endHref := strings.Index(content[endText+2:], ")")
		if endHref == -1 {
			break
		}
		endHref += endText + 2

		text := strings.TrimSpace(content[start+1 : endText])
		href := strings.TrimSpace(content[endText+2 : endHref])

		content = content[endHref+1:]

		if href == "" || text == "" {
			continue
		}

		parsed, err := url.Parse(href)
		if err != nil {
			continue
		}

		var path string
		if parsed.IsAbs() {
			if !strings.EqualFold(parsed.Host, base.Host) {
				continue
			}
			path = parsed.Path
		} else {
			path = parsed.Path
			if !strings.HasPrefix(path, "/") {
				path = "/" + path
			}
		}

		if !strings.HasPrefix(path, "/page/") {
			continue
		}

		slug := extractSlugFromPath(path)
		if slug == "" || seen[slug] {
			continue
		}
		seen[slug] = true

		u := *base
		u.Path = path

		links = append(links, ArticleLink{
			ID:    slug,
			Title: text,
			URL:   u.String(),
		})
	}

	return links
}

type headlessArticleLink struct {
	Href  string `json:"href"`
	Title string `json:"title"`
}

type headlessArticle struct {
	URL         string                `json:"url"`
	Title       string                `json:"title"`
	Description string                `json:"description"`
	Links       []headlessArticleLink `json:"links"`
}

func (c *Client) fetchArticleHeadless(ctx context.Context, slug string) (*Article, error) {
	baseURL := *c.baseURL
	baseURL.Path = "/page/" + slug
	articleURL := baseURL.String()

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

	var raw headlessArticle
	script := `(function() {
		const doc = document;
		let url = window.location.href;
		const canonicalMeta = doc.querySelector("meta[itemprop='url']") || doc.querySelector("link[rel='canonical']");
		if (canonicalMeta) {
			url = canonicalMeta.content || canonicalMeta.href || url;
		}

		let title = "";
		const headlineMeta = doc.querySelector("meta[itemprop='headline']");
		if (headlineMeta && headlineMeta.content) {
			title = headlineMeta.content;
		}
		if (!title) {
			const h1 = doc.querySelector("h1");
			if (h1 && h1.textContent) {
				title = h1.textContent.trim();
			}
		}

		let description = "";
		const descMeta = doc.querySelector("meta[itemprop='description']");
		if (descMeta && descMeta.content) {
			description = descMeta.content;
		}

		const links = [];
		const seen = new Set();
		const linkRoot = doc.querySelector("article") || doc.querySelector("main") || doc;
		const linkNodes = linkRoot.querySelectorAll("a[href^='/page/']");
		linkNodes.forEach(node => {
			const href = node.getAttribute('href');
			if (!href || seen.has(href)) return;
			seen.add(href);
			const text = (node.textContent || "").trim();
			links.push({ href: href, title: text });
		});

		return { url: url, title: title, description: description, links: links };
	})()`

	if err := chromedp.Run(
		browserCtx,
		chromedp.Navigate(articleURL),
		chromedp.WaitVisible(`main`, chromedp.ByQuery),
		chromedp.Sleep(3*time.Second),
		chromedp.Evaluate(script, &raw),
	); err != nil {
		return nil, fmt.Errorf("headless article fetch failed: %w", err)
	}

	id := slug
	if raw.URL != "" {
		if parsed, err := url.Parse(raw.URL); err == nil {
			if s := extractSlugFromPath(parsed.Path); s != "" {
				id = s
			}
		}
	}

	var links []ArticleLink
	for _, l := range raw.Links {
		u := *c.baseURL
		u.Path = l.Href
		linkID := extractSlugFromPath(u.Path)
		title := l.Title
		if title == "" {
			title = linkID
		}

		links = append(links, ArticleLink{
			ID:    linkID,
			Title: title,
			URL:   u.String(),
		})
	}

	article := &Article{
		ID:          id,
		URL:         raw.URL,
		Title:       raw.Title,
		Description: raw.Description,
		Links:       links,
	}

	return article, nil
}

func extractSlugFromPath(path string) string {
	trimmed := strings.Trim(path, "/")
	if trimmed == "" {
		return ""
	}

	parts := strings.Split(trimmed, "/")
	return parts[len(parts)-1]
}

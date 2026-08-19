package scraper

import (
	"net/url"
	"os"
	"strings"
	"testing"
)

func mustBase(t *testing.T) *url.URL {
	t.Helper()
	u, err := url.Parse("https://grokipedia.com")
	if err != nil {
		t.Fatalf("parse base url: %v", err)
	}
	return u
}

func TestExtractSlugFromPath(t *testing.T) {
	cases := map[string]string{
		"/page/Albert_Einstein":   "Albert_Einstein",
		"/page/foo/bar":           "bar",
		"page/No_leading_slash":   "No_leading_slash",
		"":                        "",
		"/":                       "",
	}
	for in, want := range cases {
		if got := extractSlugFromPath(in); got != want {
			t.Errorf("extractSlugFromPath(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestStripInfobox(t *testing.T) {
	in := "intro text\n<!--Infobox Start [Scientists]-->\n| name = Albert\n| birth = 1879\n<!--Infobox End-->\n\nreal body"
	out := stripInfobox(in)
	if strings.Contains(out, "Infobox") {
		t.Fatalf("infobox markers remain in output: %q", out)
	}
	if !strings.Contains(out, "intro text") || !strings.Contains(out, "real body") {
		t.Fatalf("non-infobox content stripped: %q", out)
	}
}

func TestStripInfobox_NoEndMarker(t *testing.T) {
	in := "before\n<!--Infobox Start [X]-->\n| name = Albert\nafter"
	out := stripInfobox(in)
	if out != in {
		t.Fatalf("expected unchanged input when no end marker, got %q", out)
	}
}

func TestStripInfobox_NoStartMarker(t *testing.T) {
	in := "just text"
	if out := stripInfobox(in); out != in {
		t.Fatalf("expected unchanged input when no start marker, got %q", out)
	}
}

func TestStripInfobox_MultipleBlocks(t *testing.T) {
	in := "a<!--Infobox Start [X]-->b<!--Infobox End-->c<!--Infobox Start [Y]-->d<!--Infobox End-->e"
	out := stripInfobox(in)
	if out != "ace" {
		t.Fatalf("expected %q got %q", "ace", out)
	}
}

func TestRenderArticleContent_StripsLeadingArticleContentLine(t *testing.T) {
	in := "Article content\n# Title\n\nbody text"
	out := renderArticleContent(in)
	if strings.Contains(out, "Article content") {
		t.Fatalf("leading 'Article content' line not stripped: %q", out)
	}
	if !strings.Contains(out, "<h1") {
		t.Fatalf("expected rendered h1, got %q", out)
	}
}

func TestRenderArticleContent_Empty(t *testing.T) {
	if out := renderArticleContent(""); out != "" {
		t.Fatalf("expected empty output, got %q", out)
	}
	if out := renderArticleContent("   \n\n  "); out != "" {
		t.Fatalf("expected empty output for whitespace, got %q", out)
	}
}

func TestRenderArticleContent_StripsInfobox(t *testing.T) {
	in := "# Albert Einstein\n<!--Infobox Start [Scientists]-->\n| name = Albert\n<!--Infobox End-->\n\nReal paragraph."
	out := renderArticleContent(in)
	if strings.Contains(out, "name = Albert") {
		t.Fatalf("infobox content rendered into output: %q", out)
	}
	if !strings.Contains(out, "Real paragraph") {
		t.Fatalf("real content missing from output: %q", out)
	}
}

func TestExtractArticleLinksFromContent(t *testing.T) {
	base := mustBase(t)
	md := `# Einstein

He developed [special relativity](/page/Special_relativity) in 1905.
See also [general relativity](/page/General_relativity).
External: [wikipedia](https://en.wikipedia.org/wiki/Albert_Einstein).
Same link twice: [special relativity](/page/Special_relativity).
Relative non-page: [home](/).
`
	links := extractArticleLinksFromContent(md, base)
	if len(links) != 2 {
		t.Fatalf("expected 2 unique /page/ links, got %d: %+v", len(links), links)
	}
	want := map[string]bool{"Special_relativity": true, "General_relativity": true}
	for _, l := range links {
		if !want[l.ID] {
			t.Errorf("unexpected link id %q", l.ID)
		}
	}
}

func TestExtractArticleLinksFromContent_AbsoluteGrokipedia(t *testing.T) {
	base := mustBase(t)
	md := `[physics](https://grokipedia.com/page/Physics)`
	links := extractArticleLinksFromContent(md, base)
	if len(links) != 1 || links[0].ID != "Physics" {
		t.Fatalf("expected Physics link, got %+v", links)
	}
}

func TestExtractArticleLinksFromContent_RejectsOtherHosts(t *testing.T) {
	base := mustBase(t)
	md := `[wiki](https://en.wikipedia.org/page/Physics)`
	if links := extractArticleLinksFromContent(md, base); len(links) != 0 {
		t.Fatalf("expected no links for foreign host, got %+v", links)
	}
}

func TestParseArticle_LinksAndTitle(t *testing.T) {
	base := mustBase(t)
	f, err := os.Open("testdata/article.html")
	if err != nil {
		t.Fatalf("open fixture: %v", err)
	}
	defer f.Close()

	article, err := parseArticle(f, "Albert_Einstein", base)
	if err != nil {
		t.Fatalf("parseArticle: %v", err)
	}
	if article.Title != "Albert Einstein" {
		t.Errorf("title = %q, want %q", article.Title, "Albert Einstein")
	}
	if !strings.Contains(article.Description, "German-born theoretical physicist") {
		t.Errorf("description missing expected text: %q", article.Description)
	}

	wantSlugs := map[string]bool{
		"Special_relativity":   true,
		"General_relativity":   true,
		"Ulm":                  true,
		"Nobel_Prize_in_Physics": true,
	}
	got := make(map[string]bool, len(article.Links))
	for _, l := range article.Links {
		got[l.ID] = true
	}
	for slug := range wantSlugs {
		if !got[slug] {
			t.Errorf("expected link %q not found; links=%+v", slug, article.Links)
		}
	}
	// Non-/page/ links must not be included.
	if got["physics"] {
		t.Errorf("non-/page/ search link leaked into article links")
	}
	// Links must be deduplicated.
	count := 0
	for _, l := range article.Links {
		if l.ID == "Special_relativity" {
			count++
		}
	}
	if count != 1 {
		t.Errorf("Special_relativity appeared %d times, expected 1", count)
	}
}

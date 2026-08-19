package scraper

type SearchResult struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	URL     string `json:"url"`
	Snippet string `json:"snippet,omitempty"`
}

type ArticleLink struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	URL   string `json:"url"`
}

type Article struct {
	ID          string        `json:"id"`
	URL         string        `json:"url"`
	Title       string        `json:"title"`
	Description string        `json:"description"`
	Content     string        `json:"content,omitempty"`
	Summary     string        `json:"summary,omitempty"`
	Categories  []string      `json:"categories,omitempty"`
	LastUpdated string        `json:"last_updated,omitempty"`
	Links       []ArticleLink `json:"links"`
}

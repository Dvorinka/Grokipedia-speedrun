"use client";

import { useEffect, useState } from "react";

import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/toast-provider";
import type { Article, GameState, DailyChallenge, SearchResult } from "@/lib/api";
import { ArticleLinkSanitizer, ArticlePrefetcher } from "@/components/article-links";
import { ArticlePathGraph } from "@/components/article-path-graph";
import { ArticleToc } from "@/components/article-toc";
import { formatArticleSlug } from "@/lib/utils";
import {
  getArticle,
  createSoloGame,
  moveGame,
  finishGame,
  getDailyChallenge,
  startDailyGame,
  searchArticles
} from "@/lib/api";

function formatMillis(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0.0s";
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((ms % 1000) / 100);
  const mm = minutes.toString().padStart(2, "0");
  const ss = seconds.toString().padStart(2, "0");
  return `${mm}:${ss}.${tenths}`;
}

function stripImages(html: string): string {
  return html.replace(/<img[\s\S]*?>/gi, "");
}

export default function SoloGamePage() {
  const { showToast } = useToast();
  const [startSlug, setStartSlug] = useState("");
  const [targetSlug, setTargetSlug] = useState("");
  const [displayName, setDisplayName] = useState("");

  const [game, setGame] = useState<GameState | null>(null);
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [daily, setDaily] = useState<DailyChallenge | null>(null);
  const [dailyLoading, setDailyLoading] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [slugQuery, setSlugQuery] = useState("");
  const [slugResults, setSlugResults] = useState<SearchResult[]>([]);
  const [slugLoading, setSlugLoading] = useState(false);
  const [slugError, setSlugError] = useState<string | null>(null);
  const [slugSelectedIndex, setSlugSelectedIndex] = useState(-1);
  const [activeSlugField, setActiveSlugField] = useState<"start" | "target" | null>(null);

  useEffect(() => {
    if (!game || game.status !== "active") {
      return;
    }
    const startedAt = Date.parse(game.started_at);
    if (Number.isNaN(startedAt)) {
      return;
    }

    setElapsedMs(Date.now() - startedAt);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 250);

    return () => window.clearInterval(id);
  }, [game?.id, game?.status, game?.started_at]);

  useEffect(() => {
    if (!game || game.status !== "active") {
      return;
    }

    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && (event.key === "f" || event.key === "g")) {
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [game?.id, game?.status]);

  useEffect(() => {
    async function loadDaily() {
      setDailyLoading(true);
      setDailyError(null);
      try {
        const challenge = await getDailyChallenge();
        setDaily(challenge);
      } catch (err) {
        setDaily(null);
        setDailyError("Failed to load today's daily challenge.");
      } finally {
        setDailyLoading(false);
      }
    }

    loadDaily();
  }, []);

  useEffect(() => {
    const trimmed = slugQuery.trim();
    if (!trimmed) {
      setSlugResults([]);
      setSlugSelectedIndex(-1);
      setSlugLoading(false);
      setSlugError(null);
      return;
    }

    let cancelled = false;
    setSlugLoading(true);
    setSlugError(null);

    const handle = window.setTimeout(async () => {
      try {
        const data = await searchArticles(trimmed);
        if (cancelled) return;
        setSlugResults(data);
        setSlugSelectedIndex(data.length > 0 ? 0 : -1);
      } catch {
        if (cancelled) return;
        setSlugError("Search failed. Ensure the backend is running on port 8080.");
        setSlugResults([]);
        setSlugSelectedIndex(-1);
      } finally {
        if (!cancelled) {
          setSlugLoading(false);
        }
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [slugQuery]);

  async function loadArticleFor(slug: string) {
    const art = await getArticle(slug);
    setArticle(art);
  }

  function onSlugInputChange(field: "start" | "target", value: string) {
    if (field === "start") {
      setStartSlug(value);
    } else {
      setTargetSlug(value);
    }
    setActiveSlugField(field);
    setSlugQuery(value);
  }

  function onSlugInputKeyDown(field: "start" | "target", event: React.KeyboardEvent<HTMLInputElement>) {
    if (slugResults.length === 0) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSlugSelectedIndex(prev => {
        const next = prev + 1;
        if (next >= slugResults.length) return slugResults.length - 1;
        return next;
      });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSlugSelectedIndex(prev => {
        const next = prev - 1;
        if (next < 0) return 0;
        return next;
      });
    } else if (event.key === "Enter") {
      if (slugSelectedIndex >= 0 && slugSelectedIndex < slugResults.length) {
        event.preventDefault();
        const target = slugResults[slugSelectedIndex];
        if (field === "start") {
          setStartSlug(target.id);
        } else {
          setTargetSlug(target.id);
        }
        setSlugResults([]);
        setSlugSelectedIndex(-1);
        setActiveSlugField(null);
      }
    }
  }

  function onSlugSuggestionClick(field: "start" | "target", result: SearchResult) {
    if (field === "start") {
      setStartSlug(result.id);
    } else {
      setTargetSlug(result.id);
    }
    setSlugResults([]);
    setSlugSelectedIndex(-1);
    setActiveSlugField(null);
  }

  async function onCreateGame(event: React.FormEvent) {
    event.preventDefault();
    if (!startSlug.trim() || !targetSlug.trim()) {
      setError("Start and target slugs are required.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const state = await createSoloGame({
        startSlug: startSlug.trim(),
        targetSlug: targetSlug.trim(),
        displayName: displayName.trim() || undefined
      });
      setGame(state);
      await loadArticleFor(state.player.current_article_slug);
    } catch (err) {
      setError("Failed to create game. Ensure the backend is running.");
      showToast({
        variant: "destructive",
        title: "Failed to create game",
        description: "Ensure the backend is running and the slugs are valid."
      });
      setGame(null);
      setArticle(null);
    } finally {
      setLoading(false);
    }
  }

  async function onStartDaily() {
    if (loading || dailyLoading) return;
    setLoading(true);
    setError(null);
    try {
      const state = await startDailyGame({
        displayName: displayName.trim() || undefined
      });
      setGame(state);
      await loadArticleFor(state.player.current_article_slug);
    } catch (err) {
      setError("Failed to start daily challenge. Ensure the backend is running.");
      showToast({
        variant: "destructive",
        title: "Failed to start daily challenge",
        description: "Please try again in a moment."
      });
      setGame(null);
      setArticle(null);
    } finally {
      setLoading(false);
    }
  }

  async function onMove(nextSlug: string) {
    if (!game) return;
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const state = await moveGame(game.id, nextSlug);
      const reachedTarget =
        state.player.current_article_slug === state.target_article_slug;

      if (reachedTarget && !state.player.finished) {
        const finished = await finishGame(state.id);
        setGame(finished);
        await loadArticleFor(finished.player.current_article_slug);
        showToast({
          variant: "success",
          title: "Run finished",
          description: `Time ${formatMillis(
            finished.player.finish_time_ms || 0
          )} · ${finished.player.clicks} clicks`
        });
      } else {
        setGame(state);
        await loadArticleFor(state.player.current_article_slug);
      }
    } catch (err) {
      setError("Move failed. It might be an invalid link.");
      showToast({
        variant: "destructive",
        title: "Move failed",
        description: "The selected link is not a valid outgoing article for this step."
      });
    } finally {
      setLoading(false);
    }
  }

  async function onFinish() {
    if (!game) return;
    setLoading(true);
    setError(null);
    try {
      const state = await finishGame(game.id);
      setGame(state);
      showToast({
        variant: "success",
        title: "Run finished",
        description: `Time ${formatMillis(effectiveElapsedMs)} · ${game.player.clicks} clicks`
      });
    } catch (err) {
      setError("Failed to finish game.");
      showToast({
        variant: "destructive",
        title: "Failed to finish run",
        description: "The server could not finalize this game."
      });
    } finally {
      setLoading(false);
    }
  }

  const effectiveElapsedMs =
    game && game.status === "completed" && game.player.finish_time_ms
      ? game.player.finish_time_ms
      : elapsedMs;

  return (
    <div className="flex w-full flex-1 flex-col gap-8">
      <section className="flex flex-col gap-2">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Solo speedrun</p>
        <h1 className="text-2xl font-semibold tracking-tight">Solo game</h1>
        <p className="text-sm text-muted-foreground">
          Create a solo run between two Grokipedia articles. Use the search page to find
          valid slugs, then play using only the outgoing links below.
        </p>
      </section>

      {!game && (
        <>
          <div className="flex flex-col gap-4 rounded-3xl bg-surface-base/80 p-4 shadow-md ring-1 ring-border/60">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col gap-1 text-sm">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                  Daily challenge
                </p>
                {daily && !dailyError ? (
                  <>
                    <p className="text-sm text-foreground">
                      Day {daily.date} · from
                      <span className="font-mono text-xs"> {formatArticleSlug(daily.start_slug)}</span> to
                      <span className="font-mono text-xs"> {formatArticleSlug(daily.target_slug)}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Same pair for everyone today. See how quickly you can connect them.
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {dailyLoading
                      ? "Loading daily challenge..."
                      : dailyError || "No daily challenge available yet."}
                  </p>
                )}
              </div>
              <Button
                type="button"
                disabled={loading || dailyLoading || !daily}
                onClick={onStartDaily}
                variant="outline"
                className="rounded-full px-5 border border-border bg-surface-base text-xs font-medium text-foreground hover:bg-surface-base/80"
              >
                {loading || dailyLoading ? "Starting..." : "Play daily challenge"}
              </Button>
            </div>
            <form
              onSubmit={onCreateGame}
              className="mt-4 flex flex-col gap-3 border-t border-border/60 pt-4 text-sm"
            >
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-muted-foreground">Start article slug</label>
                <div className="relative">
                  <input
                    value={startSlug}
                    onChange={event => onSlugInputChange("start", event.target.value)}
                    onFocus={() => {
                      setActiveSlugField("start");
                      setSlugQuery(startSlug);
                    }}
                    onKeyDown={event => onSlugInputKeyDown("start", event)}
                    className="w-full rounded-[18px] border border-border bg-surface-base/80 px-3 py-2 text-sm shadow-sm outline-none ring-0 focus-visible:ring-0"
                    placeholder="Search or paste slug..."
                    spellCheck={false}
                  />
                  {activeSlugField === "start" && slugResults.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1 rounded-2xl border border-border bg-surface-base/95 p-2 text-xs shadow-sm">
                      {slugResults.map((result, index) => (
                        <button
                          key={result.id}
                          type="button"
                          onClick={() => onSlugSuggestionClick("start", result)}
                          className={`flex w-full flex-col items-start gap-0.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-surface-base/70 ${
                            index === slugSelectedIndex ? "border border-foreground" : ""
                          }`}
                        >
                          <span className="truncate font-medium text-foreground">{result.title}</span>
                          <span className="truncate font-mono text-[11px] text-muted-foreground">
                            {result.id}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {activeSlugField === "start" && slugLoading && !slugError && (
                  <p className="mt-1 text-xs text-muted-foreground">Searching articles			</p>
                )}
                {activeSlugField === "start" && slugError && (
                  <p className="mt-1 text-xs text-destructive">{slugError}</p>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-muted-foreground">Target article slug</label>
                <div className="relative">
                  <input
                    value={targetSlug}
                    onChange={event => onSlugInputChange("target", event.target.value)}
                    onFocus={() => {
                      setActiveSlugField("target");
                      setSlugQuery(targetSlug);
                    }}
                    onKeyDown={event => onSlugInputKeyDown("target", event)}
                    className="w-full rounded-[18px] border border-border bg-surface-base/80 px-3 py-2 text-sm shadow-sm outline-none ring-0 focus-visible:ring-0"
                    placeholder="Search or paste slug..."
                    spellCheck={false}
                  />
                  {activeSlugField === "target" && slugResults.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1 rounded-2xl border border-border bg-surface-base/95 p-2 text-xs shadow-sm">
                      {slugResults.map((result, index) => (
                        <button
                          key={result.id}
                          type="button"
                          onClick={() => onSlugSuggestionClick("target", result)}
                          className={`flex w-full flex-col items-start gap-0.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-surface-base/70 ${
                            index === slugSelectedIndex ? "border border-foreground" : ""
                          }`}
                        >
                          <span className="truncate font-medium text-foreground">{result.title}</span>
                          <span className="truncate font-mono text-[11px] text-muted-foreground">
                            {result.id}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {activeSlugField === "target" && slugLoading && !slugError && (
                  <p className="mt-1 text-xs text-muted-foreground">Searching articles			</p>
                )}
                {activeSlugField === "target" && slugError && (
                  <p className="mt-1 text-xs text-destructive">{slugError}</p>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-muted-foreground">Display name (optional)</label>
                <input
                  value={displayName}
                  onChange={event => setDisplayName(event.target.value)}
                  className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  placeholder="e.g. your nickname"
                />
              </div>
              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={loading}
                  variant="outline"
                  className="rounded-full px-5 border border-border bg-surface-base text-sm font-medium text-foreground hover:bg-surface-base/80"
                >
                  {loading ? "Creating..." : "Start solo run"}
                </Button>
              </div>
            </form>
          </div>
        </>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {game && (
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-10">
          <aside className="hidden text-sm lg:sticky lg:top-24 lg:flex lg:w-[220px] lg:flex-col lg:gap-4">
            <div className="flex flex-col gap-3">
              <div className="rounded-2xl border border-border/70 bg-surface-base/80 p-3 shadow-md">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Run info
                </p>
                <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">Status:</span> {game.status}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Clicks:</span> {game.player.clicks}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Time:</span> {formatMillis(effectiveElapsedMs)}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Start:</span> {formatArticleSlug(game.start_article_slug)}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Target:</span> {formatArticleSlug(game.target_article_slug)}
                  </p>
                </div>
              </div>
              <div className="rounded-2xl border border-border/70 bg-surface-base/80 p-3 shadow-md">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Path
                </p>
                <ol className="space-y-1 text-xs text-muted-foreground">
                  {game.path.map(step => (
                    <li key={step.step_index} className="truncate">
                      <span className="font-medium text-foreground">{step.step_index + 1}.</span>{" "}
                      {formatArticleSlug(step.article_slug)}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
            <ArticleToc />
          </aside>

          <div className="flex min-w-0 flex-1 flex-col gap-6">
            <div className="flex flex-col gap-2">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Current article</p>
              <h2 className="text-xl font-semibold tracking-tight">
                {article?.title || game.player.current_article_slug}
              </h2>
              {article?.summary && (
                <p className="text-sm text-muted-foreground">{article.summary}</p>
              )}
            </div>

            <div className="flex flex-col gap-3 lg:hidden">
              <div className="rounded-2xl border border-border/70 bg-surface-base/80 p-3 shadow-md">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Run info
                </p>
                <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">Status:</span> {game.status}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Clicks:</span> {game.player.clicks}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Time:</span> {formatMillis(effectiveElapsedMs)}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Start:</span> {formatArticleSlug(game.start_article_slug)}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">Target:</span> {formatArticleSlug(game.target_article_slug)}
                  </p>
                </div>
              </div>
              <div className="rounded-2xl border border-border/70 bg-surface-base/80 p-3 shadow-md">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Path
                </p>
                <ol className="space-y-1 text-xs text-muted-foreground">
                  {game.path.map(step => (
                    <li key={step.step_index} className="truncate">
                      <span className="font-medium text-foreground">{step.step_index + 1}.</span>{" "}
                      {formatArticleSlug(step.article_slug)}
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold tracking-tight">Article content</h3>
              {article ? (
                <div className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-surface-base/80 p-3 text-sm leading-relaxed">
                  <article
                    className="article-body"
                    dangerouslySetInnerHTML={{ __html: stripImages(article.content || "") }}
                  />
                  <ArticleLinkSanitizer onArticleClick={onMove} />
                  <ArticlePrefetcher key={game.player.current_article_slug} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Article content will appear here once the game starts.
                </p>
              )}
            </section>

            {game.status === "active" && game.player.current_article_slug === game.target_article_slug && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={onFinish}
                  disabled={loading}
                  variant="outline"
                  className="rounded-full px-5 border border-border bg-surface-base text-sm font-medium text-foreground hover:bg-surface-base/80"
                >
                  {loading ? "Finishing..." : "Finish run"}
                </Button>
              </div>
            )}

            {game.status === "completed" && (
              <section className="mt-2 flex flex-col gap-4 rounded-2xl border border-border/70 bg-surface-base/80 p-3 text-sm">
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold tracking-tight">Run summary</h3>
                  <p>
                    Time: <span className="font-medium">{formatMillis(effectiveElapsedMs)}</span>
                  </p>
                  <p>
                    Clicks: <span className="font-medium">{game.player.clicks}</span>
                  </p>
                </div>

                {game.path.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs font-semibold tracking-tight">Your path between articles</p>
                    <ArticlePathGraph
                      path={game.path}
                      startSlug={game.start_article_slug}
                      targetSlug={game.target_article_slug}
                    />
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

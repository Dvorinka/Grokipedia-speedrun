"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { Article, GameState } from "@/lib/api";
import { getArticle, getGame } from "@/lib/api";
import { ArticleLinkSanitizer } from "@/components/article-links";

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

export default function ReplayPage(props: { params: { id: string } }) {
  const gameId = Number(props.params.id);

  const [game, setGame] = useState<GameState | null>(null);
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(gameId)) {
      setError("Invalid game id.");
      return;
    }

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const state = await getGame(gameId);
        setGame(state);
        const art = await getArticle(state.player.current_article_slug);
        setArticle(art);
      } catch (err) {
        setError((err as Error).message || "Failed to load replay.");
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [gameId]);

  const effectiveElapsedMs =
    game && game.status === "completed" && game.player.finish_time_ms
      ? game.player.finish_time_ms
      : game
      ? Date.now() - Date.parse(game.started_at)
      : 0;

  if (!Number.isFinite(gameId)) {
    return (
      <div className="flex w-full flex-col gap-4">
        <p className="text-sm text-destructive">Invalid game id.</p>
        <Button asChild>
          <Link href="/profile">Back to profile</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-1 flex-col gap-8">
      <section className="flex flex-col gap-2">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Replay</p>
        <h1 className="text-2xl font-semibold tracking-tight">Game replay</h1>
        <p className="text-sm text-muted-foreground">
          Read-only view of a finished or ongoing run. You can inspect the path and article content,
          but you cannot make moves.
        </p>
      </section>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading && !game && <p className="text-sm text-muted-foreground">Loading replay...</p>}

      {game && (
        <div className="flex flex-col gap-6 rounded-3xl border border-border/70 bg-slate-950/70 p-4 shadow-xl lg:flex-row lg:items-start lg:gap-10">
          <aside className="sticky top-24 hidden w-64 flex-shrink-0 text-sm lg:block">
            <div className="mb-4 rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-md">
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
                  <span className="font-medium text-foreground">Start:</span> {game.start_article_slug}
                </p>
                <p>
                  <span className="font-medium text-foreground">Target:</span> {game.target_article_slug}
                </p>
              </div>
            </div>
            <div className="rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-md">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Path
              </p>
              <ol className="space-y-1 text-xs text-muted-foreground">
                {game.path.map(step => (
                  <li key={step.step_index} className="truncate">
                    <span className="font-medium text-foreground">{step.step_index + 1}.</span>{" "}
                    {step.article_slug}
                  </li>
                ))}
              </ol>
            </div>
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

            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold tracking-tight">Article content</h3>
              {article ? (
                <div className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-slate-950/80 p-3 text-sm leading-relaxed">
                  <article
                    className="article-body"
                    dangerouslySetInnerHTML={{ __html: stripImages(article.content || "") }}
                  />
                  <ArticleLinkSanitizer mode="detail" />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Article content will appear here once the replay loads.
                </p>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Article, GameState } from "@/lib/api";
import { getArticle, getGame } from "@/lib/api";
import { ArticleLinkSanitizer } from "@/components/article-links";
import { createLobbySocket, type LobbyWsMessage, type WsGamePlayer } from "@/lib/websocket";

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

export default function SpectateGamePage(props: { params: { id: string } }) {
  const gameId = Number(props.params.id);

  const [game, setGame] = useState<GameState | null>(null);
  const [article, setArticle] = useState<Article | null>(null);
  const [players, setPlayers] = useState<WsGamePlayer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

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
        setError((err as Error).message || "Failed to load game.");
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [gameId]);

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
    if (!game || !Number.isFinite(game.lobby_id)) {
      return;
    }

    let socket: WebSocket | null = null;

    try {
      socket = createLobbySocket(game.lobby_id);
    } catch {
      return () => {};
    }

    socket.onmessage = event => {
      let msg: LobbyWsMessage;
      try {
        msg = JSON.parse(event.data) as LobbyWsMessage;
      } catch {
        return;
      }
      if (msg.type === "game_state" && msg.game_id === game.id && msg.players) {
        setPlayers(msg.players);
      }
    };

    return () => {
      if (socket) {
        socket.close();
      }
    };
  }, [game?.id, game?.lobby_id]);

  const effectiveElapsedMs =
    game && game.status === "completed" && game.player.finish_time_ms
      ? game.player.finish_time_ms
      : elapsedMs;

  if (!Number.isFinite(gameId)) {
    return (
      <div className="flex w-full flex-col gap-4">
        <p className="text-sm text-destructive">Invalid game id.</p>
        <Button asChild>
          <Link href="/lobbies">Back to lobbies</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-1 flex-col gap-8">
      <section className="flex flex-col gap-2">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Spectating</p>
        <h1 className="text-2xl font-semibold tracking-tight">Multiplayer race (spectator)</h1>
        <p className="text-sm text-muted-foreground">
          Watch an ongoing or finished race. You can see the current article and racers' progress,
          but you cannot control any moves.
        </p>
      </section>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading && !game && <p className="text-sm text-muted-foreground">Loading game...</p>}

      {game && (
        <div className="flex flex-col gap-6 rounded-3xl border border-border/70 bg-slate-950/70 p-4 shadow-xl lg:flex-row lg:items-start lg:gap-10">
          <aside className="sticky top-24 hidden w-64 flex-shrink-0 text-sm lg:block">
            <div className="mb-4 rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-md">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Race info
              </p>
              <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">Status:</span> {game.status}
                </p>
                <p>
                  <span className="font-medium text-foreground">Your view:</span> first player in race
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
                Path (tracked player)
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
            {players.length > 0 && (
              <div className="mt-4 rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-md">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Racers
                </p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {players
                    .slice()
                    .sort((a, b) => {
                      if (a.finished && b.finished) {
                        return a.finish_time_ms - b.finish_time_ms;
                      }
                      if (a.finished) return -1;
                      if (b.finished) return 1;
                      return a.clicks - b.clicks;
                    })
                    .map(p => {
                      const name =
                        p.display_name ||
                        (p.user_id && p.user_id.length > 0 ? p.user_id : `Player #${p.player_id}`);
                      const right = p.finished
                        ? formatMillis(p.finish_time_ms)
                        : `${p.clicks} click${p.clicks === 1 ? "" : "s"}`;
                      return (
                        <li key={p.player_id} className="flex items-center justify-between gap-2">
                          <span className="truncate">{name}</span>
                          <span className="text-[11px] opacity-80">{right}</span>
                        </li>
                      );
                    })}
                </ul>
              </div>
            )}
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
                  Article content will appear here once the game loads.
                </p>
              )}
            </section>

            {game.status === "completed" && (
              <section className="mt-2 flex flex-col gap-2 rounded-2xl border border-border/70 bg-slate-950/80 p-3 text-sm">
                <h3 className="text-sm font-semibold tracking-tight">Race summary</h3>
                <p>
                  Time (tracked player): <span className="font-medium">{formatMillis(effectiveElapsedMs)}</span>
                </p>
                <p>
                  Clicks (tracked player): <span className="font-medium">{game.player.clicks}</span>
                </p>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

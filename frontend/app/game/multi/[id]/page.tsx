"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/toast-provider";
import type { Article, GameState } from "@/lib/api";
import { ArticleLinkSanitizer, ArticlePrefetcher } from "@/components/article-links";
import { ArticlePathGraph } from "@/components/article-path-graph";
import { getArticle, getGame, moveGame, finishGame } from "@/lib/api";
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

export default function MultiGamePage(props: { params: { id: string } }) {
  const router = useRouter();
  const gameId = Number(props.params.id);

  const { showToast } = useToast();
  const [game, setGame] = useState<GameState | null>(null);
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [players, setPlayers] = useState<WsGamePlayer[]>([]);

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
        showToast({
          variant: "destructive",
          title: "Failed to load game",
          description: "Please check your connection and try again."
        });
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
    if (!game || game.status !== "active") {
      return;
    }

    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [game?.id, game?.status]);

  useEffect(() => {
    if (!game || !Number.isFinite(game.lobby_id)) {
      return;
    }

    let socket: WebSocket | null = null;
    let cancelled = false;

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
      cancelled = true;
      if (socket) {
        socket.close();
      }
    };
  }, [game?.id, game?.lobby_id]);

  async function loadArticleFor(slug: string) {
    const art = await getArticle(slug);
    setArticle(art);
  }

  async function onMove(nextSlug: string) {
    if (!game) return;
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const state = await moveGame(game.id, nextSlug);
      setGame(state);
      await loadArticleFor(state.player.current_article_slug);
    } catch (err) {
      setError("Move failed. It might be an invalid link.");
      showToast({
        variant: "destructive",
        title: "Move failed",
        description: "That link is not a valid outgoing article for this step."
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
        title: "Race finished",
        description: `Time ${formatMillis(effectiveElapsedMs)} · ${game.player.clicks} clicks`
      });
    } catch (err) {
      setError("Failed to finish game.");
      showToast({
        variant: "destructive",
        title: "Failed to finish race",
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

  const sortedPlayers = players
    .slice()
    .sort((a, b) => {
      if (a.finished && b.finished) {
        return a.finish_time_ms - b.finish_time_ms;
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return a.clicks - b.clicks;
    });

  const currentPlayerRank =
    game && sortedPlayers.length > 0
      ? (() => {
          const index = sortedPlayers.findIndex(p => p.player_id === game.player.id);
          return index >= 0 ? index + 1 : null;
        })()
      : null;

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
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Multiplayer race</p>
        <h1 className="text-2xl font-semibold tracking-tight">Multiplayer game</h1>
        {game && (
          <p className="text-xs text-muted-foreground">
            Spectator link:{" "}
            <Link
              href={`/game/spectate/${game.id}`}
              className="font-mono text-[11px] text-sky-400 underline underline-offset-2"
            >
              /game/spectate/{game.id}
            </Link>
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          You and other players share the same start and target Grokipedia articles. Follow only links
          inside the article content to reach the target.
        </p>
      </section>

      {loading && !game && (
        <p className="text-sm text-muted-foreground">Loading game</p>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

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
            {players.length > 0 && (
              <div className="mt-4 rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-md">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Racers
                </p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {sortedPlayers.map(p => {
                      const isSelf = game && p.player_id === game.player.id;
                      const name =
                        p.display_name ||
                        (p.user_id && p.user_id.length > 0
                          ? p.user_id
                          : `Player #${p.player_id}`);
                      const label = isSelf ? `${name} (you)` : name;
                      const right = p.finished
                        ? formatMillis(p.finish_time_ms)
                        : `${p.clicks} click${p.clicks === 1 ? "" : "s"}`;
                      return (
                        <li key={p.player_id} className="flex items-center justify-between gap-2">
                          <span className={`truncate ${isSelf ? "font-semibold text-foreground" : ""}`}>
                            {label}
                          </span>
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
                  <ArticleLinkSanitizer onArticleClick={onMove} />
                  <ArticlePrefetcher key={game.player.current_article_slug} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Article content will appear here once the game loads.
                </p>
              )}
            </section>

            {game.status === "active" && game.player.current_article_slug === game.target_article_slug && (
              <div className="flex justify-end">
                <Button type="button" onClick={onFinish} disabled={loading}>
                  {loading ? "Finishing..." : "Finish run"}
                </Button>
              </div>
            )}

            {game.status === "completed" && (
              <section className="mt-2 flex flex-col gap-4 rounded-2xl border border-border/70 bg-slate-950/80 p-3 text-sm">
                <h3 className="text-sm font-semibold tracking-tight">Race summary</h3>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-border/60 bg-slate-950/80 p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Your time</p>
                    <p className="mt-1 text-lg font-semibold">
                      {formatMillis(effectiveElapsedMs)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-slate-950/80 p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Your clicks</p>
                    <p className="mt-1 text-lg font-semibold">{game.player.clicks}</p>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-slate-950/80 p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Your rank</p>
                    <p className="mt-1 text-lg font-semibold">
                      {currentPlayerRank ? `#${currentPlayerRank}` : "—"}
                    </p>
                  </div>
                </div>

                {sortedPlayers.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs font-semibold tracking-tight">Leaderboard</p>
                    <div className="overflow-x-auto">
                      <table className="min-w-full border-separate border-spacing-y-1 text-xs">
                        <thead className="text-[11px] uppercase tracking-wide text-muted-foreground">
                          <tr>
                            <th className="px-2 py-1 text-left">#</th>
                            <th className="px-2 py-1 text-left">Player</th>
                            <th className="px-2 py-1 text-right">Time</th>
                            <th className="px-2 py-1 text-right">Clicks</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sortedPlayers.map((p, index) => {
                            const isSelf = game && p.player_id === game.player.id;
                            const name =
                              p.display_name ||
                              (p.user_id && p.user_id.length > 0
                                ? p.user_id
                                : `Player #${p.player_id}`);
                            return (
                              <tr
                                key={p.player_id}
                                className={`rounded-xl border border-transparent ${
                                  isSelf ? "bg-sky-500/20 text-foreground" : "bg-slate-950/60"
                                }`}
                              >
                                <td className="px-2 py-1 text-left align-middle text-[11px] font-medium">
                                  {index + 1}
                                </td>
                                <td className="px-2 py-1 text-left align-middle">
                                  <span className={isSelf ? "font-semibold" : ""}>
                                    {isSelf ? `${name} (you)` : name}
                                  </span>
                                </td>
                                <td className="px-2 py-1 text-right align-middle">
                                  {p.finished ? formatMillis(p.finish_time_ms) : "—"}
                                </td>
                                <td className="px-2 py-1 text-right align-middle">{p.clicks}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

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

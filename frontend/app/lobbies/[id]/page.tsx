"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/toast-provider";
import type { AuthUser } from "@/lib/auth";
import { ensureAuthUser } from "@/lib/auth";
import type { LobbyDetail, LobbyMember } from "@/lib/api";
import { getLobby, getLobbyGame, joinLobby, leaveLobby, readyLobby, unreadyLobby, startLobby } from "@/lib/api";
import { createLobbySocket, type LobbyWsMessage } from "@/lib/websocket";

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

function sortMembers(members: LobbyMember[], currentUser?: AuthUser | null): LobbyMember[] {
  const copy = [...members];
  copy.sort((a, b) => {
    // Owner first
    if (a.role === "owner" && b.role !== "owner") return -1;
    if (b.role === "owner" && a.role !== "owner") return 1;
    // Current user next
    if (currentUser) {
      if (a.user_id === currentUser.id && b.user_id !== currentUser.id) return -1;
      if (b.user_id === currentUser.id && a.user_id !== currentUser.id) return 1;
    }
    // Otherwise by join time
    return new Date(a.joined_at).getTime() - new Date(b.joined_at).getTime();
  });
  return copy;
}

export default function LobbyDetailPage(props: { params: { id: string } }) {
  const router = useRouter();
  const lobbyId = Number(props.params.id);

  const { showToast } = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [lobby, setLobby] = useState<LobbyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [current, detail] = await Promise.all([ensureAuthUser(), getLobby(lobbyId)]);
        setUser(current);
        setLobby(detail);
      } catch (err) {
        setError((err as Error).message || "Failed to load lobby.");
      } finally {
        setLoading(false);
      }
    }

    if (!Number.isFinite(lobbyId)) {
      setError("Invalid lobby id.");
      setLoading(false);
      return;
    }

    load();
  }, [lobbyId]);

  useEffect(() => {
    if (!Number.isFinite(lobbyId) || !user) {
      return;
    }

    let socket: WebSocket | null = null;
    let cancelled = false;

    try {
      socket = createLobbySocket(lobbyId);
    } catch {
      return () => {};
    }

    socket.onopen = () => {
      if (!cancelled) {
        setWsConnected(true);
      }
    };

    socket.onclose = () => {
      if (!cancelled) {
        setWsConnected(false);
      }
    };

    socket.onerror = () => {
      if (!cancelled) {
        setWsConnected(false);
      }
    };

    socket.onmessage = event => {
      let msg: LobbyWsMessage;
      try {
        msg = JSON.parse(event.data) as LobbyWsMessage;
      } catch {
        return;
      }

      if (msg.type === "lobby_state" && msg.lobby) {
        setLobby(msg.lobby);
        return;
      }

      if (msg.type === "countdown" && msg.start_at) {
        const target = Date.parse(msg.start_at);
        if (!Number.isNaN(target)) {
          const update = () => {
            const now = Date.now();
            const diffMs = target - now;
            const seconds = Math.max(0, Math.ceil(diffMs / 1000));
            setCountdownSeconds(seconds);
          };
          update();
          const id = window.setInterval(update, 250);
          window.setTimeout(() => {
            window.clearInterval(id);
          }, Math.max(0, target - Date.now()) + 5000);
        }
        return;
      }

      if (msg.type === "game_started" && msg.game_id) {
        setCountdownSeconds(null);
        router.push(`/game/multi/${msg.game_id}`);
        return;
      }
    };

    return () => {
      cancelled = true;
      if (socket) {
        socket.close();
      }
    };
  }, [lobbyId, user]);

  const currentMember =
    lobby && user ? lobby.members.find(m => m.user_id === user.id) ?? null : null;
  const isMember = !!currentMember;
  const isReady = !!currentMember?.ready;
  const isOwner = currentMember?.role === "owner";

  async function handleJoin() {
    if (!lobby) return;
    setActionLoading(true);
    setError(null);
    try {
      await joinLobby(lobby.id);
      const detail = await getLobby(lobby.id);
      setLobby(detail);
    } catch (err) {
      setError((err as Error).message || "Failed to join lobby.");
      showToast({
        variant: "destructive",
        title: "Failed to join lobby",
        description: (err as Error).message || "Please try again in a moment."
      });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleStart() {
    if (!lobby) return;
    setActionLoading(true);
    setError(null);
    try {
      await startLobby(lobby.id);
      const game = await getLobbyGame(lobby.id);
      router.push(`/game/multi/${game.game_id}`);
    } catch (err) {
      setError((err as Error).message || "Failed to start lobby.");
      showToast({
        variant: "destructive",
        title: "Failed to start lobby",
        description: (err as Error).message || "Ensure all players are ready and try again."
      });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleLeave() {
    if (!lobby) return;
    setActionLoading(true);
    setError(null);
    try {
      await leaveLobby(lobby.id);
      router.push("/lobbies");
    } catch (err) {
      setError((err as Error).message || "Failed to leave lobby.");
      showToast({
        variant: "destructive",
        title: "Failed to leave lobby",
        description: (err as Error).message || "Please try again in a moment."
      });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleToggleReady() {
    if (!lobby) return;
    setActionLoading(true);
    setError(null);
    try {
      if (isReady) {
        await unreadyLobby(lobby.id);
      } else {
        await readyLobby(lobby.id);
      }
      const detail = await getLobby(lobby.id);
      setLobby(detail);
    } catch (err) {
      setError((err as Error).message || "Failed to update ready state.");
      showToast({
        variant: "destructive",
        title: "Failed to update ready state",
        description: (err as Error).message || "Please try again in a moment."
      });
    } finally {
      setActionLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="flex w-full flex-col gap-4">
        <p className="text-sm text-muted-foreground">Loading lobby...</p>
      </div>
    );
  }

  if (!lobby) {
    return (
      <div className="flex w-full flex-col gap-4">
        <p className="text-sm text-destructive">Lobby not found.</p>
        <Button asChild>
          <Link href="/lobbies">Back to lobbies</Link>
        </Button>
      </div>
    );
  }

  const members = sortMembers(lobby.members, user);
  const maxSlots = Math.max(4, members.length);
  const allReady = members.length > 0 && members.every(m => m.ready);

  return (
    <div className="flex w-full flex-col gap-6">
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Lobby</p>
            <h1 className="text-2xl font-semibold tracking-tight">Lobby #{lobby.id}</h1>
            <p className="text-sm text-muted-foreground">
              Fortnite-inspired staging area: stand side-by-side, ready up, and wait for the countdown.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/lobbies">Back to lobbies</Link>
          </Button>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </section>

      <section className="rounded-3xl border border-sky-500/40 bg-gradient-to-br from-sky-500/30 via-slate-900/80 to-slate-950 p-4 shadow-[0_0_40px_rgba(56,189,248,0.35)]">
        <div className="mb-4 flex items-center justify-between text-xs text-sky-100/90">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-slate-950/60 px-2 py-0.5 font-semibold uppercase tracking-wide">
              Code {lobby.code}
            </span>
            <span className="rounded-full bg-slate-950/40 px-2 py-0.5 uppercase tracking-wide">
              Mode {lobby.mode}
            </span>
            <span className="rounded-full bg-slate-950/40 px-2 py-0.5 uppercase tracking-wide">
              {lobby.status}
            </span>
          </div>
          <span className="text-[11px]">
            {members.length} / {maxSlots} players
          </span>
        </div>

        <div className="flex gap-3 overflow-x-auto pb-3">
          {Array.from({ length: maxSlots }).map((_, index) => {
            const member = members[index];
            const isCurrent = member && user && member.user_id === user.id;
            const isMemberOwner = member?.role === "owner";
            const ready = !!member?.ready;

            return (
              <div
                key={member ? member.user_id : `empty-${index}`}
                className="flex h-64 w-40 flex-col items-center justify-between rounded-2xl border border-sky-400/60 bg-gradient-to-b from-sky-400/40 via-slate-900/80 to-slate-950 px-3 py-3 shadow-xl transition-transform duration-200 hover:-translate-y-1 hover:shadow-[0_0_40px_rgba(56,189,248,0.6)]"
              >
                <div className="flex w-full items-center justify-between text-[10px] uppercase tracking-wide text-sky-100/90">
                  <span className="rounded-full bg-slate-950/70 px-2 py-0.5 font-semibold">
                    {isMemberOwner ? "Leader" : "Player"}
                  </span>
                  {ready && (
                    <span className="rounded-full bg-emerald-400 px-2 py-0.5 font-semibold text-slate-950 shadow-[0_0_20px_rgba(52,211,153,0.8)] animate-pulse">
                      Ready
                    </span>
                  )}
                </div>

                <div className="mt-4 flex flex-1 flex-col items-center justify-center gap-3">
                  <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-sky-300/80 bg-slate-900/80 text-xs font-semibold uppercase text-sky-100">
                    {member ? member.username[0]?.toUpperCase() ?? "?" : "+"}
                  </div>
                  <div className="text-center text-xs text-sky-50">
                    <p className="font-semibold">
                      {member ? member.username : "Empty slot"}
                    </p>
                    {member && (
                      <p className="text-[11px] text-sky-100/80">
                        {member.role === "owner" ? "Party leader" : "Racer"}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex w-full items-center justify-between text-[10px] text-sky-100/80">
                  {member ? (
                    <span className="opacity-80">
                      Joined {new Date(member.joined_at).toLocaleTimeString()}
                    </span>
                  ) : (
                    <span className="opacity-60">Waiting for player...</span>
                  )}
                  {isCurrent && <span className="font-semibold">You</span>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
          <span>
            Runs will use the same start/target for everyone. Once all players are ready, the
            leader can start the race (coming in the realtime phase).
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!user && (
            <>
              <Button asChild size="sm" variant="outline">
                <Link href="/login">Log in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/signup">Sign up</Link>
              </Button>
            </>
          )}
          {(!user || !isMember) && (
            <Button size="sm" disabled={actionLoading} onClick={handleJoin}>
              {actionLoading ? "Joining..." : "Join lobby"}
            </Button>
          )}
          {user && isMember && (
            <>
              <Button
                size="sm"
                variant={isReady ? "outline" : "default"}
                disabled={actionLoading}
                onClick={handleToggleReady}
              >
                {actionLoading ? "Updating..." : isReady ? "Unready" : "Ready up"}
              </Button>
              <Button size="sm" variant="outline" disabled={actionLoading} onClick={handleLeave}>
                {actionLoading ? "Leaving..." : "Leave lobby"}
              </Button>
              {isOwner && (
                <Button
                  size="sm"
                  variant="default"
                  disabled={actionLoading || lobby.status !== "open" || !allReady}
                  onClick={handleStart}
                >
                  {actionLoading ? "Starting..." : "Start race"}
                </Button>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

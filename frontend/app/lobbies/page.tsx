"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/toast-provider";
import type { LobbySummary } from "@/lib/api";
import { listLobbies, createLobby } from "@/lib/api";

export default function LobbyListPage() {
  const router = useRouter();
  const { showToast } = useToast();
  const [lobbies, setLobbies] = useState<LobbySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await listLobbies();
        setLobbies(data);
      } catch (err) {
        setError((err as Error).message || "Failed to load lobbies.");
      } finally {
        setLoading(false);
      }
    }

    load();
  }, []);

  async function onCreateLobby(isPrivate: boolean) {
    setCreating(true);
    setError(null);
    try {
      const lobby = await createLobby({ isPrivate, mode: "time" });
      router.push(`/lobbies/${lobby.id}`);
    } catch (err) {
      setError((err as Error).message || "Failed to create lobby.");
      showToast({
        variant: "destructive",
        title: "Failed to create lobby",
        description: (err as Error).message || "Please try again in a moment."
      });
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <section className="flex flex-col gap-2">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Lobbies</p>
        <h1 className="text-2xl font-semibold tracking-tight">Multiplayer lobbies</h1>
        <p className="text-sm text-muted-foreground">
          Create a lobby or join one that's already running to race other players between two Grokipedia
          articles in real time.
        </p>
      </section>

      <section className="flex flex-wrap items-center gap-3 rounded-3xl bg-gradient-to-r from-sky-500/20 via-slate-950/70 to-violet-500/20 p-4 shadow-md ring-1 ring-border/60">
        <Button disabled={creating} onClick={() => onCreateLobby(false)}>
          {creating ? "Creating..." : "Create public lobby"}
        </Button>
        <Button disabled={creating} variant="outline" onClick={() => onCreateLobby(true)}>
          {creating ? "Creating..." : "Create private lobby"}
        </Button>
        <Button disabled={creating} variant="outline" onClick={() => onCreateLobby(true)}>
          {creating ? "Creating..." : "Create lobby with 6-digit code"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Public lobbies are open to everyone. Private lobbies are invite-only via a shareable 6-digit code.
        </p>
      </section>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Open lobbies</h2>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading lobbies...</p>
        ) : lobbies.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No open lobbies yet. Create one to start a race and share the code with friends.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {lobbies.map(lobby => (
              <Link
                key={lobby.id}
                href={`/lobbies/${lobby.id}`}
                className="group relative flex h-48 flex-col justify-between overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-sky-500/30 via-slate-900/70 to-slate-950 p-4 shadow-[0_0_24px_rgba(56,189,248,0.4)] transition-transform hover:-translate-y-1 hover:shadow-[0_0_40px_rgba(56,189,248,0.7)]"
              >
                <div className="flex items-center justify-between text-xs uppercase tracking-wide text-sky-100/90">
                  <span className="rounded-full bg-slate-900/60 px-2 py-0.5 text-[10px] font-semibold">
                    Code {lobby.code}
                  </span>
                  <span className="text-[10px] font-medium opacity-80">{lobby.mode} mode</span>
                </div>
                <div className="mt-4 flex flex-1 flex-col justify-between">
                  <div className="space-y-1 text-sm text-sky-50">
                    <p className="text-xs font-medium text-sky-100/80">Lobby</p>
                    <p className="text-base font-semibold tracking-tight">
                      {lobby.member_count} player{lobby.member_count === 1 ? "" : "s"} waiting
                    </p>
                  </div>
                  <div className="mt-4 flex items-end justify-between text-[11px] text-sky-100/80">
                    <span className="opacity-80">
                      Created {new Date(lobby.created_at).toLocaleTimeString()}
                    </span>
                    <span className="rounded-full bg-sky-500/80 px-2 py-0.5 text-[10px] font-semibold text-slate-950">
                      Join lobby
                    </span>
                  </div>
                </div>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-sky-400/40 via-transparent" />
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

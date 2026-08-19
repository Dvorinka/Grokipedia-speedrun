"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { AuthUser } from "@/lib/auth";
import { fetchCurrentUser } from "@/lib/auth";
import type { UserStats, UserGameSummary, RankedEntry } from "@/lib/api";
import { getMyStats, getMyGameHistory, getLeaderboard, enqueueRanked, dequeueRanked } from "@/lib/api";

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

export default function ProfilePage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [recentRuns, setRecentRuns] = useState<UserGameSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ladder, setLadder] = useState<RankedEntry[] | null>(null);
  const [queueBusy, setQueueBusy] = useState(false);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const current = await fetchCurrentUser();
        if (!current) {
          setUser(null);
          setStats(null);
          setRecentRuns(null);
          return;
        }
        setUser(current);
        try {
          const [s, history, ladderEntries] = await Promise.all([
            getMyStats(),
            getMyGameHistory(),
            getLeaderboard()
          ]);
          setStats(s);
          setRecentRuns(history);
          setLadder(ladderEntries);
        } catch (err) {
          setError("Failed to load stats, history, or leaderboard.");
        }
      } catch (err) {
        setError("Failed to load profile.");
      } finally {
        setLoading(false);
      }
    }

    load();
  }, []);

  async function onJoinRanked() {
    setQueueBusy(true);
    setError(null);
    try {
      await enqueueRanked();
    } catch (err) {
      setError("Failed to join ranked queue.");
    } finally {
      setQueueBusy(false);
    }
  }

  async function onLeaveRanked() {
    setQueueBusy(true);
    setError(null);
    try {
      await dequeueRanked();
    } catch (err) {
      setError("Failed to leave ranked queue.");
    } finally {
      setQueueBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex w-full flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-muted-foreground">Loading your profile...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex w-full flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-muted-foreground">
          You need to be logged in to view your profile.
        </p>
        <div className="flex gap-3">
          <Button asChild>
            <Link href="/login">Log in</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/signup">Sign up</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <section className="flex flex-col gap-2">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Profile</p>
        <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
        <p className="text-sm text-muted-foreground">
          Overview of your Grokipedia identity, solo stats, ranked ladder, and recent runs.
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-surface-base/70 p-5 text-sm shadow-sm ring-1 ring-border/60">
        <h2 className="text-sm font-semibold tracking-tight">Account</h2>
        <p>
          <span className="font-medium">Username:</span> {user.username}
        </p>
        <p>
          <span className="font-medium">Email:</span> {user.email}
        </p>
        <p>
          <span className="font-medium">Joined:</span> {new Date(user.created_at).toLocaleString()}
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-surface-base/70 p-5 text-sm shadow-sm ring-1 ring-border/60">
        <h2 className="text-sm font-semibold tracking-tight">Solo run stats</h2>
        {stats ? (
          <div className="space-y-1">
            <p>
              <span className="font-medium">Total runs:</span> {stats.total_runs}
            </p>
            <p>
              <span className="font-medium">Finished runs:</span> {stats.finished_runs}
            </p>
            <p>
              <span className="font-medium">Best time:</span>{" "}
              {stats.best_time_ms > 0 ? formatMillis(stats.best_time_ms) : "—"}
            </p>
            <p>
              <span className="font-medium">Total clicks:</span> {stats.total_clicks}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No recorded runs yet.</p>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-surface-base/70 p-5 text-sm shadow-sm ring-1 ring-border/60">
        <h2 className="text-sm font-semibold tracking-tight">Ranked ladder (basic)</h2>
        <p className="text-xs text-muted-foreground">
          Experimental ranked mode. Ratings start at 1000; future phases can update them after races.
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={queueBusy} onClick={onJoinRanked}>
            {queueBusy ? "Working..." : "Join ranked queue"}
          </Button>
          <Button size="sm" variant="outline" disabled={queueBusy} onClick={onLeaveRanked}>
            {queueBusy ? "Working..." : "Leave queue"}
          </Button>
        </div>
        <div className="mt-3 overflow-x-auto">
          {ladder && ladder.length > 0 ? (
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-1 pr-2">Rank</th>
                  <th className="py-1 pr-2">Player</th>
                  <th className="py-1 pr-2 text-right">Rating</th>
                </tr>
              </thead>
              <tbody>
                {ladder.map((entry, index) => (
                  <tr key={entry.user_id} className="border-b border-border last:border-0">
                    <td className="py-1 pr-2 align-top">{index + 1}</td>
                    <td className="py-1 pr-2 align-top">{entry.username}</td>
                    <td className="py-1 pr-2 align-top text-right">{entry.rating}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-xs text-muted-foreground">No leaderboard data yet.</p>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-surface-base/70 p-5 text-sm shadow-sm ring-1 ring-border/60">
        <h2 className="text-sm font-semibold tracking-tight">Recent runs</h2>
        {recentRuns && recentRuns.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-1 pr-2">When</th>
                  <th className="py-1 pr-2">Path</th>
                  <th className="py-1 pr-2 text-right">Clicks</th>
                  <th className="py-1 pr-2 text-right">Time</th>
                  <th className="py-1 pr-2 text-right">Status</th>
                  <th className="py-1 pl-2 text-right">Replay</th>
                </tr>
              </thead>
              <tbody>
                {recentRuns.map(run => (
                  <tr key={run.game_id} className="border-b border-border last:border-0">
                    <td className="py-1 pr-2 align-top">
                      {new Date(run.started_at).toLocaleString()}
                    </td>
                    <td className="py-1 pr-2 align-top">
                      <span className="font-medium">{run.start_article_slug}</span>
                      <span className="mx-1 text-muted-foreground">→</span>
                      <span>{run.target_article_slug}</span>
                    </td>
                    <td className="py-1 pr-2 align-top text-right">{run.clicks}</td>
                    <td className="py-1 pr-2 align-top text-right">
                      {run.finish_time_ms > 0 ? formatMillis(run.finish_time_ms) : "—"}
                    </td>
                    <td className="py-1 pr-2 align-top text-right">
                      {run.finished ? "Finished" : "In progress"}
                    </td>
                    <td className="py-1 pl-2 align-top text-right">
                      <Link
                        href={`/replay/${run.game_id}`}
                        className="text-[11px] text-sky-400 underline underline-offset-2"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No recent runs yet.</p>
        )}
      </section>
    </div>
  );
}

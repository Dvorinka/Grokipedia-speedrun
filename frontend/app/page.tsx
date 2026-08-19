"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Search as SearchIcon, Timer, Users, Calendar } from "lucide-react";

import type { SearchResult } from "@/lib/api";
import { searchArticles } from "@/lib/api";

export default function SearchPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedIndex, setSelectedIndex] = useState(-1);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const url = new URL(window.location.href);
    const focusParam = url.searchParams.get("focus");
    if (!focusParam) return;

    if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }

    url.searchParams.delete("focus");
    const newUrl = url.pathname + url.search + url.hash;
    window.history.replaceState({}, "", newUrl);
  }, []);

  useEffect(() => {
    const handler = () => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    };

    window.addEventListener("grok-search-focus", handler);
    return () => window.removeEventListener("grok-search-focus", handler);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSelectedIndex(-1);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    const handle = window.setTimeout(async () => {
      try {
        const data = await searchArticles(trimmed);
        if (cancelled) return;
        setResults(data);
        setSelectedIndex(data.length > 0 ? 0 : -1);
      } catch {
        if (cancelled) return;
        setError("Search failed. Ensure the backend is running on port 8080.");
        setResults([]);
        setSelectedIndex(-1);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [query]);

  async function onSearch(event: React.FormEvent) {
    event.preventDefault();
    if (!query.trim()) {
      return;
    }

    if (results.length === 0) {
      return;
    }

    const index =
      selectedIndex >= 0 && selectedIndex < results.length ? selectedIndex : 0;
    const target = results[index];
    router.push(`/articles/${encodeURIComponent(target.id)}`);
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (results.length === 0) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex(prev => {
        const next = prev + 1;
        if (next >= results.length) return results.length - 1;
        return next;
      });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex(prev => {
        const next = prev - 1;
        if (next < 0) return 0;
        return next;
      });
    } else if (event.key === "Enter") {
      if (selectedIndex >= 0 && selectedIndex < results.length) {
        event.preventDefault();
        const target = results[selectedIndex];
        router.push(`/articles/${encodeURIComponent(target.id)}`);
      }
    }
  }

  return (
    <div className="flex w-full flex-1 flex-col items-center">
      <div className="w-full max-w-2xl px-4">
        <section className="flex flex-col items-center gap-3 text-center">
          <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
            Grokipedia
          </p>
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Grokipedia Speedrun{" "}
            <span className="align-middle text-xs text-muted-foreground">v0.2</span>
          </h1>
          <p className="max-w-md text-sm text-muted-foreground">
            Start on one article, reach the target using only in-article links.
            Race the clock solo, or in realtime multiplayer lobbies.
          </p>
        </section>

        <form onSubmit={onSearch} className="relative mt-6 h-12 w-full">
          <div className="relative h-full w-full">
            <input
              ref={inputRef}
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              className="placeholder:text-transparent focus-visible:ring-ring flex h-12 w-full rounded-[24px] border border-border bg-surface-base/80 pl-10 pr-12 text-sm shadow-sm outline-none ring-0 transition-colors focus-visible:ring-0"
              spellCheck={false}
            />
            <span className="pointer-events-none absolute inset-y-0 left-3 flex w-5 items-center justify-center text-muted-foreground">
              <SearchIcon className="h-4 w-4" />
            </span>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="absolute inset-y-0 right-2 my-auto inline-flex h-9 w-9 items-center justify-center rounded-full border border-foreground bg-foreground text-background shadow transition-colors hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
            {!query && (
              <div className="pointer-events-none absolute left-10 right-0 top-1/2 -translate-y-1/2">
                <div className="text-sm opacity-25">
                  <span className="relative inline-flex w-full">
                    <span className="invisible line-clamp-1">
                      <span>Albert Einstein</span>
                    </span>
                    <span className="absolute left-0 line-clamp-1">Albert Einstein</span>
                  </span>
                </div>
              </div>
            )}
          </div>
        </form>
        {error && (
          <p className="mt-2 text-sm text-destructive">{error}</p>
        )}
        <div className="mt-4 flex flex-col gap-2">
          {results.length > 0 ? (
            results.map((result, index) => (
              <a
                key={result.id}
                href={`/articles/${encodeURIComponent(result.id)}`}
                className={`bg-surface-base border border-border flex cursor-pointer flex-col gap-1 rounded-xl p-4 text-sm transition-colors hover:bg-surface-base/80 ${
                  index === selectedIndex ? "border-primary/80" : ""
                }`}
              >
                <p className="min-w-0 truncate font-medium text-foreground">{result.title}</p>
                {result.snippet && (
                  <p className="text-xs text-muted-foreground">{result.snippet}</p>
                )}
              </a>
            ))
          ) : (
            !loading &&
            !error && (
              <p className="px-2 py-1 text-center text-sm text-muted-foreground">
                No results yet. Try a query like <span className="font-medium">"Albert Einstein"</span>.
              </p>
            )
          )}
        </div>

        <section className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Link
            href="/game/solo"
            className="group flex flex-col gap-2 rounded-2xl border border-border/70 bg-surface-base/80 p-4 shadow-sm transition-colors hover:border-primary/40 hover:bg-surface-base/70"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-foreground/10 text-foreground">
              <Timer className="h-4 w-4" />
            </span>
            <p className="text-sm font-medium text-foreground">Solo run</p>
            <p className="text-xs text-muted-foreground">
              Pick two articles and race the clock.
            </p>
          </Link>
          <Link
            href="/game/solo"
            className="group flex flex-col gap-2 rounded-2xl border border-border/70 bg-surface-base/80 p-4 shadow-sm transition-colors hover:border-primary/40 hover:bg-surface-base/70"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-foreground/10 text-foreground">
              <Calendar className="h-4 w-4" />
            </span>
            <p className="text-sm font-medium text-foreground">Daily challenge</p>
            <p className="text-xs text-muted-foreground">
              Same pair for everyone. Compare your time.
            </p>
          </Link>
          <Link
            href="/lobbies"
            className="group flex flex-col gap-2 rounded-2xl border border-border/70 bg-surface-base/80 p-4 shadow-sm transition-colors hover:border-primary/40 hover:bg-surface-base/70"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-foreground/10 text-foreground">
              <Users className="h-4 w-4" />
            </span>
            <p className="text-sm font-medium text-foreground">Lobbies</p>
            <p className="text-xs text-muted-foreground">
              Realtime multiplayer speedruns.
            </p>
          </Link>
        </section>
      </div>
    </div>
  );
}

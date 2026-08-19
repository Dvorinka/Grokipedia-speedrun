"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Menu, X, Search as SearchIcon } from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";
import { UserAvatar } from "@/components/user-avatar";

export function SiteHeader() {
	const [menuOpen, setMenuOpen] = useState(false);
	const router = useRouter();

	const closeMenu = () => setMenuOpen(false);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
				event.preventDefault();
				if (window.location.pathname === "/") {
					window.dispatchEvent(new CustomEvent("grok-search-focus"));
				} else {
					router.push("/?focus=1");
				}
			}
		};

		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [router]);

	return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-border bg-surface-base/80 backdrop-blur">
      <div className="w-full px-8">
        <div className="flex h-16 items-center gap-4">
          <div className="flex flex-1 items-center gap-6">
            <Link href="/" className="font-serif text-lg tracking-tight">
              Grokipedia{" "}
              <span className="align-middle text-xs text-muted-foreground">v0.2</span>
            </Link>
            <nav className="hidden items-center gap-3 text-xs text-muted-foreground sm:flex">
              <Link href="/" className="hover:text-foreground">
                Search
              </Link>
              <Link href="/game/solo" className="hover:text-foreground">
                Solo game
              </Link>
              <Link href="/lobbies" className="hover:text-foreground">
                Lobbies
              </Link>
            </nav>
          </div>

          <div className="hidden flex-[1.5] justify-center md:flex">
            <Link
              href="/?focus=1"
              aria-label="Open search (Ctrl+K)"
              className="inline-flex h-9 w-full max-w-md items-center justify-between gap-3 rounded-full border border-input bg-surface-base px-4 text-xs text-muted-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-surface-base/80"
              onClick={() => window.dispatchEvent(new CustomEvent("grok-search-focus"))}
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-foreground/10 text-[10px]">
                  <SearchIcon className="h-3 w-3" />
                </span>
                <span className="truncate">Search Grokipedia</span>
              </div>
              <span className="hidden items-center gap-1 rounded-md bg-foreground/10 px-1.5 py-0.5 text-[10px] font-medium sm:inline-flex">
                <span>Ctrl</span>
                <span>k</span>
              </span>
            </Link>
          </div>

          <div className="flex flex-1 items-center justify-end gap-2">
            <ThemeToggle />
            <UserAvatar />
            <button
              type="button"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-input bg-surface-base text-muted-foreground shadow-sm sm:hidden"
              aria-label={menuOpen ? "Close navigation" : "Open navigation"}
              onClick={() => setMenuOpen(open => !open)}
            >
              {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="sm:hidden border-t border-border bg-surface-base/95 pb-3 pt-2">
            <nav className="flex flex-col gap-1 text-sm text-muted-foreground">
              <Link
                href="/"
                className="rounded-md px-2 py-1 hover:bg-surface-base/80 hover:text-foreground"
                onClick={() => {
                  closeMenu();
                  window.dispatchEvent(new CustomEvent("grok-search-focus"));
                }}
              >
                Search
              </Link>
              <Link
                href="/game/solo"
                className="rounded-md px-2 py-1 hover:bg-surface-base/80 hover:text-foreground"
                onClick={closeMenu}
              >
                Solo game
              </Link>
              <Link
                href="/lobbies"
                className="rounded-md px-2 py-1 hover:bg-surface-base/80 hover:text-foreground"
                onClick={closeMenu}
              >
                Lobbies
              </Link>
            </nav>

            <Link
              href="/?focus=1"
              aria-label="Open search (Ctrl+K)"
              className="mt-3 inline-flex h-10 w-full items-center justify-between gap-3 rounded-full border border-input bg-surface-base px-4 text-xs text-muted-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-surface-base/80"
              onClick={() => {
                closeMenu();
                window.dispatchEvent(new CustomEvent("grok-search-focus"));
              }}
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-foreground/10 text-[10px]">
                  <SearchIcon className="h-3 w-3" />
                </span>
                <span className="truncate">Search Grokipedia</span>
              </div>
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}

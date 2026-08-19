"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { AuthUser } from "@/lib/auth";
import { fetchCurrentUser } from "@/lib/auth";

export function UserAvatar() {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const current = await fetchCurrentUser();
        if (!cancelled) {
          setUser(current);
        }
      } catch {
        if (!cancelled) {
          setUser(null);
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  if (user === undefined) {
    return (
      <div
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-input bg-surface-base text-xs font-medium shadow-sm"
        aria-hidden="true"
      />
    );
  }

  if (!user) {
    return (
      <Link
        href="/login"
        className="inline-flex h-9 items-center justify-center rounded-full border border-input bg-surface-base px-4 text-xs font-medium shadow-sm"
      >
        Log in
      </Link>
    );
  }

  const initials = user.username.replace(/\s+/g, "").slice(0, 2).toUpperCase();

  return (
    <Link
      href="/profile"
      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-input bg-surface-base text-xs font-medium shadow-sm"
    >
      {initials}
    </Link>
  );
}

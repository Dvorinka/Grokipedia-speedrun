"use client";

import { useEffect, useState } from "react";

import type { GamePathStep } from "@/lib/api";
import { getArticle } from "@/lib/api";

type ArticlePathGraphProps = {
  path: GamePathStep[];
  startSlug?: string;
  targetSlug?: string;
};

type TitleMap = Record<string, string>;

export function ArticlePathGraph(props: ArticlePathGraphProps) {
  const { path, startSlug, targetSlug } = props;
  const [titles, setTitles] = useState<TitleMap>({});

  useEffect(() => {
    if (!path || path.length === 0) return;

    let cancelled = false;

    async function loadTitles() {
      const uniqueSlugs = Array.from(new Set(path.map(step => step.article_slug))).slice(0, 25);
      const toFetch = uniqueSlugs.filter(slug => !titles[slug]);
      if (toFetch.length === 0) return;

      const results = await Promise.all(
        toFetch.map(async slug => {
          try {
            const article = await getArticle(slug);
            return [slug, article.title || slug] as const;
          } catch {
            return [slug, slug] as const;
          }
        })
      );

      if (cancelled) return;

      setTitles(prev => {
        const next = { ...prev };
        for (const [slug, title] of results) {
          next[slug] = title;
        }
        return next;
      });
    }

    loadTitles();

    return () => {
      cancelled = true;
    };
  }, [path, titles]);

  if (!path || path.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3 overflow-x-auto pb-1">
        {path.map((step, index) => {
          const isFirst = index === 0;
          const isLast = index === path.length - 1;
          const isStart = !!startSlug && step.article_slug === startSlug;
          const isTarget = !!targetSlug && step.article_slug === targetSlug;
          const nodeHighlight = isStart || isTarget || isFirst || isLast;

          const slug = step.article_slug;
          const title = titles[slug] || slug;
          const visitedLabel = (() => {
            const timestamp = Date.parse(step.visited_at);
            if (Number.isNaN(timestamp)) return undefined;
            return new Date(timestamp).toLocaleTimeString();
          })();

          const tooltipParts = [title];
          if (slug !== title) {
            tooltipParts.push(`Slug: ${slug}`);
          }
          if (visitedLabel) {
            tooltipParts.push(`Visited: ${visitedLabel}`);
          }
          const tooltip = tooltipParts.join(" • ");

          return (
            <div key={step.step_index} className="flex items-center gap-3">
              <div className="flex flex-col items-center gap-1 text-[11px]" title={tooltip}>
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full border text-[11px] font-medium ${
                    nodeHighlight
                      ? "border-sky-500 bg-sky-500/20 text-foreground"
                      : "border-border bg-slate-950/80 text-muted-foreground"
                  }`}
                >
                  {step.step_index + 1}
                </div>
                <span className="max-w-[160px] truncate text-[11px] text-muted-foreground">
                  {title}
                </span>
                {(isStart || isTarget) && (
                  <span className="text-[10px] uppercase tracking-wide text-sky-400">
                    {isStart ? "Start" : "Target"}
                  </span>
                )}
              </div>
              {!isLast && <div className="h-px w-8 bg-border md:w-12" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { ArticleLinkSanitizer } from "@/components/article-links";

type ArticleDetailContentProps = {
  html: string;
  headingLabel?: string;
  sanitizeMode?: "game" | "detail";
};

export function ArticleDetailContent({
  html,
  headingLabel,
  sanitizeMode = "detail"
}: ArticleDetailContentProps) {
  const label = headingLabel ?? "Main";
  function stripImages(content: string): string {
		return content.replace(/<img[\s\S]*?>/gi, "");
	}
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          {label}
        </p>
        <div className="relative rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-lg">
          <div>
            <article
              className="article-body text-sm leading-relaxed"
              dangerouslySetInnerHTML={{ __html: stripImages(html) }}
            />
          </div>
          <ArticleLinkSanitizer mode={sanitizeMode} />
        </div>
      </section>
    </div>
  );
}

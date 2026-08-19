"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import type { Article } from "@/lib/api";
import { ArticleToc } from "@/components/article-toc";
import { ArticleDetailContent } from "@/components/article-detail-content";

type ArticlePageShellProps = {
	article: Article;
};

export function ArticlePageShell({ article }: ArticlePageShellProps) {
	const [isPhone, setIsPhone] = useState(false);
	const [checkedDevice, setCheckedDevice] = useState(false);
	const [overridePhoneGuard, setOverridePhoneGuard] = useState(false);

	useEffect(() => {
		const detect = () => {
			if (typeof window === "undefined") return;
			const width = window.innerWidth;
			const ua = window.navigator.userAgent || "";
			const isMobileUa = /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
				ua
			);
			setIsPhone(width < 768 || isMobileUa);
			setCheckedDevice(true);
		};

		detect();
		window.addEventListener("resize", detect);
		return () => window.removeEventListener("resize", detect);
	}, []);

	if (!checkedDevice) {
		return null;
	}

	if (isPhone && !overridePhoneGuard) {
		return (
			<div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 rounded-2xl border border-border/70 bg-surface-base/90 p-4 text-sm">
				<h1 className="text-lg font-semibold tracking-tight">Best on a larger screen</h1>
				<p className="text-sm text-muted-foreground">
					The article view is designed for desktop and tablet. On a phone the
					layout may feel cramped, but you can still read and play.
				</p>
				<p className="text-sm text-muted-foreground">
					Continue to this article, or head back to search.
				</p>
				<Link
					href="/"
					className="text-sm font-medium text-primary underline underline-offset-2"
				>
					Go to search
				</Link>
				<button
					type="button"
					onClick={() => setOverridePhoneGuard(true)}
					className="mt-1 self-start rounded-full border border-border bg-surface-base px-3 py-1 text-xs font-medium text-foreground hover:bg-surface-base/80"
				>
					Continue to article
				</button>
			</div>
		);
	}

	const summary = article.summary || article.description;
	const isDeadEnd = !article.links || article.links.length === 0;

	return (
		<div className="flex w-full flex-1 flex-col gap-8 lg:grid lg:grid-cols-[220px_minmax(0,2.2fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
			<aside className="sticky top-24 hidden text-sm lg:block lg:w-[220px]">
				<ArticleToc />
			</aside>
			<main className="flex min-w-0 flex-col gap-8">
				<div className="flex flex-col gap-2">
					<p className="text-[11px] uppercase tracking-[0.24em] text-muted-foreground">
						Article
					</p>
					<h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
						{article.title}
					</h1>
					{summary && (
						<p className="text-sm text-muted-foreground">{summary}</p>
					)}
					{isDeadEnd && (
						<div className="mt-2 rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
							This article has no outgoing links, so it is a dead-end and cannot be used as part of a
							Grokipedia speedrun path.
						</div>
					)}
					<a
						href={article.url}
						target="_blank"
						rel="noreferrer"
						className="text-xs text-primary underline underline-offset-2"
					>
						View on Grokipedia
					</a>
				</div>
				{article.content ? (
					<ArticleDetailContent
						html={article.content}
					/>
				) : (
					<p className="text-sm text-muted-foreground">
						Full article content is not available yet.
					</p>
				)}
				<Link
						href="/"
						className="text-sm text-primary underline underline-offset-2 hover:text-primary/90"
					>
						Back to search
					</Link>
			</main>
			<div className="hidden lg:block" />
		</div>
	);
}

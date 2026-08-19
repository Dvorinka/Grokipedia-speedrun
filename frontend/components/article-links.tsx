"use client";

import { useEffect } from "react";
import { getArticleStatuses, getArticle } from "@/lib/api";

type ArticleLinkSanitizerMode = "game" | "detail";

type ArticleLinkSanitizerProps = {
	mode?: ArticleLinkSanitizerMode;
	onArticleClick?: (slug: string) => void;
};

export function ArticleLinkSanitizer({ mode = "game", onArticleClick }: ArticleLinkSanitizerProps) {
	useEffect(() => {
		const root = document.querySelector<HTMLElement>(".article-body");
		if (!root) return;

		const images = Array.from(
			root.querySelectorAll<HTMLImageElement>("img")
		);
		for (const img of images) {
			const parent = img.parentElement;
			if (parent && parent.tagName === "P") {
				const onlyImagesOrWhitespace = Array.from(parent.childNodes).every(
					node => {
						if (node.nodeType === Node.TEXT_NODE) {
							return (node.textContent || "").trim() === "";
						}
						if (node.nodeType === Node.ELEMENT_NODE) {
							return (node as HTMLElement).tagName === "IMG";
						}
						return false;
					}
				);
				if (onlyImagesOrWhitespace) {
					parent.remove();
					continue;
				}
			}
			img.remove();
		}

		const outgoingHeadings = Array.from(
			root.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")
		).filter(el => {
			const text = (el.textContent || "").trim().toLowerCase();
			return text.startsWith("outgoing links");
		});

		for (const heading of outgoingHeadings) {
			const next = heading.nextElementSibling as HTMLElement | null;
			heading.remove();
			if (
				next &&
				["UL", "OL", "P", "DIV", "SECTION"].includes(next.tagName)
			) {
				next.remove();
			}
		}

		{
			const textNodes: Text[] = [];
			const walker = document.createTreeWalker(
				root,
				NodeFilter.SHOW_TEXT
			);
			let current = walker.nextNode();
			while (current) {
				textNodes.push(current as Text);
				current = walker.nextNode();
			}
			for (const node of textNodes) {
				const original = node.textContent;
				if (!original) continue;
				const cleaned = original.replace(/https?:\/\/\S+/gi, "");
				if (cleaned !== original) {
					node.textContent = cleaned;
				}
			}
		}

		const clickHandlers: {
			el: HTMLAnchorElement;
			handler: (event: MouseEvent) => void;
		}[] = [];

		const anchors = Array.from(
			root.querySelectorAll<HTMLAnchorElement>("a[href]")
		);

		const processAnchors = (deadEndSlugs?: Set<string>) => {
			for (const a of anchors) {
				const href = a.getAttribute("href") || "";

				if (href.startsWith("#")) {
					if (mode === "detail") {
						continue;
					}
					const text = a.textContent || "";
					const span = document.createElement("span");
					span.textContent = text;
					span.className = a.className;
					a.replaceWith(span);
					continue;
				}

				if (mode === "detail") {
					const internalHref = mapGrokipediaHrefToArticleHref(href);
					if (internalHref) {
						a.setAttribute("href", internalHref);
						a.removeAttribute("target");
						a.removeAttribute("rel");
						continue;
					}
					a.remove();
					continue;
				}

				if (mode === "game" && onArticleClick) {
					const slug = mapGrokipediaHrefToSlug(href);
					if (!slug) {
						a.remove();
						continue;
					}

					if (deadEndSlugs && deadEndSlugs.has(slug)) {
						a.remove();
						continue;
					}

					a.setAttribute("data-article-slug", slug);
					const handler = (event: MouseEvent) => {
						event.preventDefault();
						onArticleClick(slug);
					};
					a.addEventListener("click", handler);
					clickHandlers.push({ el: a, handler });
					continue;
				}

				const text = a.textContent || href;
				const span = document.createElement("span");
				span.textContent = text;
				span.className = a.className;
				a.replaceWith(span);
			}
		};

		if (mode === "game" && onArticleClick) {
			const slugs = Array.from(
				new Set(
					anchors
						.map(a => mapGrokipediaHrefToSlug(a.getAttribute("href") || ""))
						.filter((s): s is string => !!s)
				)
			);
			if (slugs.length > 0) {
				getArticleStatuses(slugs)
					.then(statuses => {
						const deadEndSlugs = new Set(
							statuses
								.filter(s => s.dead_end)
								.map(s => s.slug)
						);
						processAnchors(deadEndSlugs);
					})
					.catch(() => {
						processAnchors();
					});
			} else {
				processAnchors();
			}
		} else {
			processAnchors();
		}

		return () => {
			for (const { el, handler } of clickHandlers) {
				el.removeEventListener("click", handler);
			}
		};
	});

	return null;
}

function mapGrokipediaHrefToSlug(href: string): string | null {
	let url: URL;
	try {
		if (href.startsWith("http://") || href.startsWith("https://")) {
			url = new URL(href);
		} else {
			url = new URL(href, "https://grokipedia.com");
		}
	} catch {
		return null;
	}

	const hostname = url.hostname.toLowerCase();
	if (!hostname.endsWith("grokipedia.com")) {
		return null;
	}

	const parts = url.pathname.split("/").filter(Boolean);
	if (parts.length >= 2 && parts[0].toLowerCase() === "page") {
		let slug = parts.slice(1).join("/");
		try {
			slug = decodeURIComponent(slug);
		} catch {
		}

		if (slug === "Empirical_evidence") {
			return null;
		}

		return slug;
	}

	return null;
}

function mapGrokipediaHrefToArticleHref(href: string): string | null {
	const slug = mapGrokipediaHrefToSlug(href);
	if (!slug) {
		return null;
	}
	return `/articles/${encodeURIComponent(slug)}`;
}
type ArticlePrefetcherProps = {
	enabled?: boolean;
	maxArticles?: number;
	delayMs?: number;
};

export function ArticlePrefetcher({ enabled = true, maxArticles = 16, delayMs = 150 }: ArticlePrefetcherProps) {
	useEffect(() => {
		if (!enabled) return;
		if (typeof window === "undefined") return;

		const root = document.querySelector<HTMLElement>(".article-body");
		if (!root) return;

		const anchors = Array.from(
			root.querySelectorAll<HTMLAnchorElement>("a[data-article-slug]")
		);
		if (anchors.length === 0) return;

		const slugs = Array.from(
			new Set(
				anchors
					.map(a => a.getAttribute("data-article-slug") || "")
					.map(s => s.trim())
					.filter(Boolean)
			)
		);
		if (slugs.length === 0) return;

		const limited = slugs.slice(0, maxArticles);
		let cancelled = false;

		async function run() {
			for (const slug of limited) {
				if (cancelled) return;
				try {
					await getArticle(slug);
				} catch {
					// ignore prefetch errors
				}
				if (!cancelled && delayMs > 0) {
					await new Promise(resolve => setTimeout(resolve, delayMs));
				}
			}
		}

		void run();

		return () => {
			cancelled = true;
		};
	}, [enabled, maxArticles, delayMs]);

	return null;
}


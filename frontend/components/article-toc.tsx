"use client";

import { useEffect, useState } from "react";

type TocItem = {
	id: string;
	title: string;
	level: number;
};

type TocNode = TocItem & {
	children: TocNode[];
};

export function ArticleToc() {
	const [tree, setTree] = useState<TocNode[]>([]);
	const [activeId, setActiveId] = useState<string | null>(null);
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

	useEffect(() => {
		const root = document.querySelector<HTMLElement>(".article-body");
		if (!root) return;

		const headings = Array.from(
			root.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id]")
		);

		if (headings.length === 0) {
			return;
		}

		const linear: TocItem[] = headings.map(heading => {
			const level = Number(heading.tagName.substring(1)) || 2;
			const primaryNode = heading.childNodes[0];
			const title =
				(primaryNode && primaryNode.textContent) || heading.textContent || "";

			return {
				id: heading.id,
				title: title.trim(),
				level
			};
		});

		const parentMap: Record<string, string | null> = {};
		const levelMap: Record<string, number> = {};
		const roots: TocNode[] = [];
		let currentH1: TocNode | null = null;
		let currentH2: TocNode | null = null;

		for (const item of linear) {
			const node: TocNode = { ...item, children: [] };
			levelMap[item.id] = item.level;
			if (item.level === 1) {
				roots.push(node);
				parentMap[item.id] = null;
				currentH1 = node;
				currentH2 = null;
			} else if (item.level === 2) {
				const parent = currentH1;
				if (parent) {
					parent.children.push(node);
					parentMap[item.id] = parent.id;
				} else {
					roots.push(node);
					parentMap[item.id] = null;
				}
				currentH2 = node;
			} else {
				const parent = currentH2 || currentH1;
				if (parent) {
					parent.children.push(node);
					parentMap[item.id] = parent.id;
				} else {
					roots.push(node);
					parentMap[item.id] = null;
				}
			}
		}

		setTree(roots);
		setExpanded(new Set());

		const observer = new IntersectionObserver(
			entries => {
				const visible = entries
					.filter(entry => entry.isIntersecting)
					.sort(
						(a, b) =>
							(a.target as HTMLElement).offsetTop -
							(b.target as HTMLElement).offsetTop
					);

				if (visible.length === 0) {
					return;
				}

				const id = visible[0].target.id;
				setActiveId(id);

				const level = levelMap[id] ?? 0;
				let sectionId: string | null = null;

				if (level <= 1) {
					sectionId = null;
				} else if (level === 2) {
					sectionId = id;
				} else {
					const parentId = parentMap[id];
					if (parentId && (levelMap[parentId] ?? 0) === 2) {
						sectionId = parentId;
					}
				}

				setExpanded(() => {
					if (!sectionId) return new Set<string>();
					return new Set<string>([sectionId]);
				});
			},
			{
				rootMargin: "0px 0px -70% 0px",
				threshold: 0.1
			}
		);

		for (const heading of headings) {
			observer.observe(heading);
		}

		return () => {
			observer.disconnect();
		};
	}, []);

	if (tree.length === 0) {
		return null;
	}

	const renderNode = (node: TocNode, depth: number) => {
		const hasChildren = node.children.length > 0;
		const isSection = node.level === 2;
		const showChildren =
			hasChildren && node.level === 1
				? true
				: hasChildren && node.level === 2 && expanded.has(node.id);
		const isActive = activeId === node.id;

		const indentClass = depth === 0 ? "" : depth === 1 ? "ml-2" : "ml-4";
		const baseTextClass = node.level === 1 ? "text-sm" : "text-xs";
		const textClass = isActive
			? `${baseTextClass} font-semibold text-foreground`
			: `${baseTextClass} text-muted-foreground hover:text-foreground`;
		const title = node.level >= 3 ? `• ${node.title}` : node.title;

		return (
			<li key={node.id} className={indentClass}>
				<a
						href={`#${node.id}`}
						className={`block truncate ${textClass}`}
				>
					{title}
				</a>
				{showChildren && node.children.length > 0 && (
					<ul className="mt-1 space-y-1">
						{node.children.map(child => renderNode(child, depth + 1))}
					</ul>
				)}
			</li>
		);
	};

	return (
		<nav className="text-sm">
			<ul className="space-y-1">
				{tree.map(node => renderNode(node, 0))}
			</ul>
		</nav>
	);
}

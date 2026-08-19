import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatArticleSlug(slug: string): string {
  if (!slug) return "";

  let formatted = slug;
  formatted = formatted.replace(/[_ ]*\(disambiguation\)$/i, "");
  formatted = formatted.replace(/_/g, " ");
  formatted = formatted.replace(/\s+/g, " ").trim();

  return formatted;
}

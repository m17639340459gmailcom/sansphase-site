import type { Locale } from "@/i18n/routing";

export type PostMeta = {
  slug: string;
  locale: Locale;
  title: string;
  description: string;
  date: string;
  updated?: string;
  tags: string[];
  hue: number;
  cover?: string;
  coverAlt?: string;
  coverSize?: { width: number; height: number };
  readingMinutes: number;
  /** True when the post is served from the configured default locale. */
  fallback: boolean;
};

export type Post = PostMeta & { content: string };

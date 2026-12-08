import type { SiteArticleMeta } from "@/lib/site-articles";

export type HomeJournal = readonly SiteArticleMeta[] | null | undefined;

type TopicCount = { id: string; name: string; count: number; category?: string; href?: "/resources" };
export function summarizeHomeTopics(posts: readonly Pick<SiteArticleMeta, "category">[], labels: { other: string; noCategory: string }, shelf?: { name: string; count: number }) {
  const counts = new Map<string, number>();
  for (const { category = "" } of posts) counts.set(category, (counts.get(category) ?? 0) + 1);
  const ranked: TopicCount[] = [...counts].sort((a, b) => b[1] - a[1]).map(([category, count]) =>
    category ? { id: `category:${category}`, name: category, category, count } : { id: "no-category", name: labels.noCategory, count });
  const shelfCount = shelf?.count ?? 0;
  const blogLimit = shelfCount > 0 ? 4 : 5;
  const entries = ranked.length <= blogLimit ? ranked : [
    ...ranked.slice(0, blogLimit - 1),
    { id: "other", name: labels.other, count: ranked.slice(blogLimit - 1).reduce((sum, entry) => sum + entry.count, 0) },
  ];
  if (shelf && shelfCount > 0) entries.push({ id: "resource-shelf", name: shelf.name, count: shelfCount, href: "/resources" });
  return { total: posts.length + shelfCount, topicCount: counts.size - Number(counts.has("")), entries };
}

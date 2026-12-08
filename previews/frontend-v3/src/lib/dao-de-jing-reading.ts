import { isClassicalBook } from "./classical-book-layout.ts";
import type { SiteBookChapter } from "./site-books";

type Book = {
  category: string;
  locked: boolean;
  vipOnly: boolean;
  trialChapterCount: number;
  chapters: readonly Pick<SiteBookChapter, "id" | "parts" | "locked" | "requiresVip">[];
};

export const daoDeJingSections = [
  { start: 0, label: "daoJing" },
  { start: 37, label: "deJing" },
] as const;

export function isDaoDeJingContinuous(slug: string, book: Book) {
  if (slug !== "dao-de-jing" || !isClassicalBook(book.category) || book.locked || book.vipOnly || book.trialChapterCount !== 0) return false;
  // The public manifest leaves parts at zero for chapters whose details were not requested.
  return book.chapters.length === 81 && book.chapters.every(({ id, parts, locked, requiresVip }, index) =>
    id === `chapter-${String(index + 1).padStart(2, "0")}` && (parts === 0 || parts === 1) && !locked && !requiresVip);
}

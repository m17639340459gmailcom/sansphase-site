type BookClassification = { category?: string; subcategory?: string };

export type BookCategoryDefinition = { name: string; children: readonly string[] };

export const DEFAULT_BOOK_CATEGORIES: readonly BookCategoryDefinition[] = [
  { name: "古籍", children: [] },
  { name: "AI", children: [] },
];

type CategoryChip = { key: string; label: string; count: number };
type BookCategoryGroup = CategoryChip & { children: CategoryChip[] };

function categoryKey(value = "") {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

function countChips<T extends CategoryChip>(chips: Iterable<T>, configured: number) {
  const entries = [...chips];
  return [...entries.slice(0, configured), ...entries.slice(configured).sort((a, b) => b.count - a.count)];
}

export function bookCategoryGroups(
  books: readonly BookClassification[],
  uncategorizedLabel: string,
  taxonomy: readonly BookCategoryDefinition[] = [],
): BookCategoryGroup[] {
  const groups = new Map<string, { chip: CategoryChip; children: Map<string, CategoryChip>; configuredChildren: number }>();

  function groupFor(key: string, label: string) {
    let group = groups.get(key);
    if (!group) {
      group = { chip: { key, label, count: 0 }, children: new Map(), configuredChildren: 0 };
      groups.set(key, group);
    }
    return group;
  }

  for (const { name, children } of taxonomy) {
    const key = categoryKey(name);
    if (!key) continue;
    const group = groupFor(key, name.trim());
    for (const name of children) {
      const child = categoryKey(name);
      if (!child || group.children.has(child)) continue;
      group.children.set(child, { key: child, label: name.trim(), count: 0 });
    }
    group.configuredChildren = group.children.size;
  }
  const configuredGroups = groups.size;

  for (const { category, subcategory } of books) {
    const parent = categoryKey(category);
    const group = groupFor(parent, category?.trim() || uncategorizedLabel);
    group.chip.count += 1;

    const child = categoryKey(subcategory);
    if (parent && child && subcategory) {
      const existing = group.children.get(child);
      if (existing) existing.count += 1;
      else group.children.set(child, { key: child, label: subcategory.trim(), count: 1 });
    }
  }

  const chips = [...groups.values()].map(({ chip, children, configuredChildren }) => ({
    ...chip, children: countChips(children.values(), configuredChildren),
  }));
  return countChips(chips, configuredGroups);
}

export function filterBookCategory<T extends BookClassification>(books: readonly T[], category: string | null, subcategory: string | null) {
  if (category === null) return books;
  return books.filter((book) => categoryKey(book.category) === category &&
    (subcategory === null || categoryKey(book.subcategory) === subcategory));
}

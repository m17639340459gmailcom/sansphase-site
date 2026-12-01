type BookClassification = { category?: string; subcategory?: string };

type CategoryChip = { key: string; label: string; count: number };
type BookCategoryGroup = CategoryChip & { children: CategoryChip[] };

function categoryKey(value = "") {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function bookCategoryGroups(books: readonly BookClassification[], uncategorizedLabel: string): BookCategoryGroup[] {
  const groups = new Map<string, { chip: CategoryChip; children: Map<string, CategoryChip> }>();

  for (const { category, subcategory } of books) {
    const parent = categoryKey(category);
    let group = groups.get(parent);
    if (!group) {
      group = { chip: { key: parent, label: category?.trim() || uncategorizedLabel, count: 0 }, children: new Map() };
      groups.set(parent, group);
    }
    group.chip.count += 1;

    const child = categoryKey(subcategory);
    if (parent && child && subcategory) {
      const existing = group.children.get(child);
      if (existing) existing.count += 1;
      else group.children.set(child, { key: child, label: subcategory.trim(), count: 1 });
    }
  }

  return [...groups.values()].map(({ chip, children }) => ({
    ...chip, children: [...children.values()].sort((a, b) => b.count - a.count),
  })).sort((a, b) => b.count - a.count);
}

export function filterBookCategory<T extends BookClassification>(books: readonly T[], category: string | null, subcategory: string | null) {
  if (category === null) return books;
  return books.filter((book) => categoryKey(book.category) === category &&
    (subcategory === null || categoryKey(book.subcategory) === subcategory));
}

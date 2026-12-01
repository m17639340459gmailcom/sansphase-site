export const bookSubcategoryLimit = 80;
export const bookCategoryLimit = 100;
export const bookChildrenLimit = 60;

export type BookCategory = { name: string; children: string[] };
type BookClassification = { category?: unknown; subcategory?: unknown };

export function normalizeBookLabel(value: unknown) {
  if (typeof value !== 'string') return '';
  const label = normalizeBookSubcategory(value.normalize('NFKC'));
  return label.length <= bookSubcategoryLimit && !/[\u0000-\u001f\u007f]/.test(label) ? label : '';
}

export const bookLabelKey = (value: unknown) => normalizeBookLabel(value).toLowerCase();

export function storedBookCategories(value: unknown): BookCategory[] {
  if (!Array.isArray(value)) return [];
  const categories: BookCategory[] = [];
  const entries: unknown[] = value;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || !('name' in entry)) continue;
    const name = normalizeBookLabel(entry.name);
    if (!name) continue;
    const children: unknown[] = 'children' in entry && Array.isArray(entry.children) ? entry.children : [];
    categories.push({ name, children: children.map(normalizeBookLabel).filter(Boolean) });
  }
  return categories;
}

// Explicit labels survive without books. Legacy assignments are also listed,
// using only the rows made available to the caller (published rows for readers).
export function bookTaxonomy(stored: unknown, books: BookClassification[]): BookCategory[] {
  const groups = new Map<string, { name: string; children: Map<string, string> }>();
  function add(category: unknown, children: unknown[]) {
    const name = normalizeBookLabel(category);
    if (!name) return;
    const key = bookLabelKey(name);
    let group = groups.get(key);
    if (!group) {
      group = { name, children: new Map() };
      groups.set(key, group);
    }
    for (const value of children) {
      const child = normalizeBookLabel(value);
      const childKey = bookLabelKey(child);
      if (child && !group.children.has(childKey)) group.children.set(childKey, child);
    }
  }
  for (const name of ['古籍', 'AI']) add(name, []);
  for (const { name, children } of storedBookCategories(stored)) add(name, children);
  for (const { category, subcategory } of books) add(category, [subcategory]);
  return [...groups.values()].map(({ name, children }) => ({ name, children: [...children.values()] }));
}

export function canonicalBookClassification(book: BookClassification, categories: BookCategory[]) {
  const parentKey = bookLabelKey(book.category);
  const childKey = bookLabelKey(book.subcategory);
  const parent = categories.find(group => bookLabelKey(group.name) === parentKey);
  const child = parent?.children.find(name => bookLabelKey(name) === childKey);
  return {
    category: parent?.name ?? (typeof book.category === 'string' ? book.category : ''),
    subcategory: child ?? (typeof book.subcategory === 'string' ? book.subcategory : ''),
  };
}

export function normalizeBookSubcategory(label: string) {
  return label.trim().replace(/\s+/g, " ");
}

// The existing Payload tags field is JSON. A book-only marker keeps old tag
// arrays readable through rollbacks and travels with draft and version data.
export function writeBookLabels(tags: string[], subcategory?: string) {
  return subcategory ? [...tags, { bookSubcategory: subcategory }] : tags;
}

export function readBookLabels(value: unknown): { tags: string[]; subcategory?: string } {
  const stored: unknown[] = Array.isArray(value) ? value : [];
  const tags = stored.filter((tag): tag is string => typeof tag === "string");
  for (const marker of stored) {
    if (!marker || typeof marker !== "object" || !("bookSubcategory" in marker) || typeof marker.bookSubcategory !== "string") continue;
    const subcategory = normalizeBookSubcategory(marker.bookSubcategory);
    if (subcategory && subcategory.length <= bookSubcategoryLimit) return { tags, subcategory };
  }
  return { tags };
}

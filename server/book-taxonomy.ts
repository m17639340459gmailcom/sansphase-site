export const bookSubcategoryLimit = 80;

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

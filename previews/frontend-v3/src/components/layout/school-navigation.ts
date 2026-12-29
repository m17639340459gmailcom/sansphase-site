const schoolPages = new Set(["works", "software", "resources", "about", "contact"]);

export function parseSchoolPages(header: string | null): ReadonlySet<string> {
  return new Set(header?.split(",").map((key) => key.trim()).filter((key) => schoolPages.has(key)));
}

// Only internal navigation labels use this mapping. The backend enforces access.
export function schoolLinkVisible(blocked: ReadonlySet<string>, href: string) {
  const section = href.replace(/^\/(?:zh|en)(?=\/)/, "").split(/[/?#]/, 2)[1];
  switch (section) {
    case "work":
    case "projects": return !blocked.has("works");
    case "blog": return !blocked.has("about");
    case "learning": return !blocked.has("resources");
    default: return !blocked.has(section);
  }
}

const sizedContentImage = /^(\/api(\/author)?\/media\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\?w=\d+&view=content(&preview=[\w.-]+)?$/i;

export type ContentImageScope = "public" | "author";

export function contentImageOriginal(source: string, scope: ContentImageScope = "public") {
  const image = sizedContentImage.exec(source);
  if (!image) return null;
  const [, path, authorPath, previewGrant] = image;
  // Keep the original on the same media route. Only the public route accepts grants.
  if (Boolean(authorPath) !== (scope === "author") || (authorPath && previewGrant)) return null;
  return `${path}?view=content${previewGrant ?? ""}`;
}

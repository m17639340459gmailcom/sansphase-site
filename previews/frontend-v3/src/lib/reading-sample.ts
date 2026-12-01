import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DomUtils, ElementType, parseDocument } from "htmlparser2";
import { z } from "zod";

export const readingSamplePath = "/reading-sample";
export const sampleChapterId = "CH-13";

const chapterKey = /^(?:CH-\d{2}|OPEN-01|TOOL-01)$/;
const imageKey = /^(?:CH-\d{2}|OPEN-01|TOOL-01)-F\d{2}$/;
const manuscriptImage = z.object({
  file: z.string().regex(/^assets\/[A-Za-z0-9-]+\.webp$/),
  width: z.number().positive(),
  height: z.number().positive(),
  altSuggestion: z.string().optional(),
});
const publicationSchema = z.object({
  fields: z.object({ title: z.string(), summary: z.string(), category: z.string() }),
  chapters: z.array(z.object({ deliveryKey: z.string().regex(chapterKey), title: z.string() })),
  images: z.array(manuscriptImage.extend({ key: z.string() })),
  cover: manuscriptImage.optional().catch(undefined),
  source: z.object({ author: z.string().trim().min(1).max(160) }).optional().catch(undefined),
  publication: z.object({ publishedAt: z.string().max(40) }).optional().catch(undefined),
});

type ElementNode = ReturnType<typeof parseDocument>["children"][number];
type SampleBlock = {
  id: string;
  html?: string;
  heading?: { level: number; title: string };
  image?: string;
  caption?: string;
};

const manuscriptTags = new Set(["p", "h2", "h3", "h4", "em", "strong", "table", "thead", "tbody", "tr", "td", "th", "ol", "ul", "li", "blockquote"]);

function cleanMarkup(node: ElementNode): string {
  if (node.type === ElementType.Text) return DomUtils.getOuterHTML(node, { encodeEntities: "utf8" });
  if (node.type !== ElementType.Tag) return "";
  const contents = node.children.map(cleanMarkup).join("");
  return manuscriptTags.has(node.name) ? "<" + node.name + ">" + contents + "</" + node.name + ">" : contents;
}

export function parseReadingSampleBlocks(html: string) {
  const nodes = parseDocument(html).children.filter(
    (node): node is Extract<ElementNode, { name: string }> => node.type === ElementType.Tag,
  );
  const blocks: SampleBlock[] = [];
  for (const [index, node] of nodes.entries()) {
    const id = "sample-" + (blocks.length + 1);
    const title = DomUtils.textContent(node).trim();
    const marker = /^【插图 ([\w-]+)[：:]/u.exec(title)?.[1];
    if (marker && imageKey.test(marker)) {
      const next = nodes[index + 1];
      const caption = next && DomUtils.textContent(next).trim();
      blocks.push({ id, image: marker, caption: caption?.startsWith("图 " + marker) ? caption : undefined });
      continue;
    }
    if (blocks.at(-1)?.caption === title) continue;
    const markup = cleanMarkup(node);
    if (!markup) continue;
    const level = /^h([2-4])$/.exec(node.name)?.[1];
    blocks.push({ id, html: markup, heading: level ? { level: Number(level), title } : undefined });
  }
  return blocks;
}

export function readingSampleDirectory(env: Record<string, string | undefined> = process.env) {
  return env.NODE_ENV === "development" ? env.SANSPHASE_V3_READING_SAMPLE_DIR || null : null;
}

export async function loadReadingSample(directory: string, chapter: string | undefined) {
  if (chapter && !chapterKey.test(chapter)) return null;
  const publication = publicationSchema.parse(JSON.parse(await readFile(join(directory, "book-data.json"), "utf8")));
  const chapterIndex = publication.chapters.findIndex(({ deliveryKey }) => chapter === deliveryKey);
  if (chapter && chapterIndex === -1) return null;
  const blocks = chapter ? parseReadingSampleBlocks(await readFile(join(directory, "chapters", chapter + ".body.html"), "utf8")) : [];
  const cover = chapter ? publication.cover : undefined;
  const coverBytes = cover ? await readFile(join(directory, cover.file)).catch(() => null) : null;
  const images = new Map<string, { src: string; width: number; height: number; altSuggestion?: string }>();
  for (const image of publication.images) {
    if (!blocks.some((block) => block.image === image.key)) continue;
    const bytes = await readFile(join(directory, image.file));
    images.set(image.key, { ...image, src: "data:image/webp;base64," + bytes.toString("base64") });
  }
  return {
    chapterIndex,
    blocks,
    images,
    cover: cover && coverBytes ? {
      src: "data:image/webp;base64," + coverBytes.toString("base64"), width: cover.width, height: cover.height,
    } : undefined,
    author: publication.source?.author,
    publicationDate: publication.publication?.publishedAt,
    book: {
      ...publication.fields,
      href: readingSamplePath + "/overview",
      vipOnly: false,
      chapters: publication.chapters.map(({ deliveryKey: id, title }) => ({
        id, title, href: readingSamplePath + "/" + id,
        number: id.startsWith("CH-") ? Number(id.slice(3)) : undefined,
      })),
    },
  };
}

import render from "dom-serializer";
import { DomUtils, parseDocument } from "htmlparser2";
import { contentImageOriginal, type ContentImageScope } from "./content-image-original.ts";

type ChildNode = ReturnType<typeof parseDocument>["children"][number];
type ElementNode = Extract<ChildNode, { attribs: Record<string, string> }>;
const isElement = (node: ChildNode): node is ElementNode => node.type === "tag";

export type ClassicalScanPage = { block: string; preview: string; original: string; alt: string; caption?: string };

export function isClassicalBook(category: string) {
  return category.trim() === "古籍";
}

function scanPage(image: ElementNode, block: string, caption: string | undefined, scope: ContentImageScope): ClassicalScanPage | undefined {
  const preview = image.attribs.src;
  const original = preview && contentImageOriginal(preview, scope);
  if (!preview || !original) return;
  return { block, preview, original, alt: image.attribs.alt ?? "", caption };
}

function takeImages(block: ElementNode, scope: ContentImageScope) {
  const images = DomUtils.findAll((node) => node.name === "img", block.children);
  const figures = new Map<ElementNode, ElementNode | undefined>();
  const imageLinks = new Set<ElementNode>();
  const scans: ClassicalScanPage[] = [];
  for (const [index, image] of images.entries()) {
    let caption: string | undefined;
    for (let parent = image.parent; parent && parent !== block; parent = parent.parent) {
      if (!isElement(parent)) continue;
      if (parent.name === "a") imageLinks.add(parent);
      if (parent.name !== "figure") continue;
      const node = parent.children.filter(isElement).find((child) => child.name === "figcaption");
      figures.set(parent, node);
      caption = node && DomUtils.textContent(node).trim();
      break;
    }
    const id = block.attribs["data-book-block"];
    const scan = scanPage(image, index === 0 ? id : `${id}:image-${index + 1}`, caption, scope);
    if (scan) scans.push(scan);
    DomUtils.removeElement(image);
  }
  for (const [figure, caption] of figures) {
    if (caption) DomUtils.removeElement(caption);
    if (!DomUtils.textContent(figure).trim()) DomUtils.removeElement(figure);
  }
  for (const link of imageLinks) {
    if (!DomUtils.textContent(link).trim()) DomUtils.removeElement(link);
  }
  return { hasImages: images.length > 0, scans };
}

export function prepareClassicalBookLayout(fragments: readonly string[], scope: ContentImageScope = "public") {
  const documents = fragments.map((fragment) => parseDocument(fragment));
  const blocks = documents.flatMap((document) => document.children
    .filter(isElement)
    .filter((node) => Boolean(node.attribs["data-book-block"])));
  const blockStarts = blocks.filter((block) => block.attribs["data-book-offset"] === "0");
  const changed = new Set<ReturnType<typeof parseDocument>>();
  const roles = new Map<string, "original" | "commentary" | "illustration-slot">();
  const scans: ClassicalScanPage[] = [];
  let hasReadingText = false;

  function paragraphLead(element: ElementNode | undefined): {
    role?: "original" | "commentary";
    label: string;
    text: string;
    fullyBold: boolean;
  } | null {
    if (element?.name !== "p") return null;
    const first = element.children.find((child) => child.type !== "text" || child.data.trim());
    const text = DomUtils.textContent(element).trimStart();
    const label = first && isElement(first) && ["strong", "b"].includes(first.name)
      ? DomUtils.textContent(first).trim()
      : "";
    const role = element.attribs["data-book-role"];
    return {
      role: role === "original" || role === "commentary" ? role : undefined,
      label: label.replace(/[：:]$/u, "").trim(),
      text,
      fullyBold: label !== "" && label === text.trimEnd(),
    };
  }

  function isCommentary(lead: ReturnType<typeof paragraphLead>) {
    if (lead?.role) return lead.role === "commentary";
    return lead?.label === "解读" || /^解读\s*[：:]/u.test(lead?.text ?? "");
  }

  for (const [index, block] of blockStarts.entries()) {
    const id = block.attribs["data-book-block"];
    if (roles.has(id)) continue;
    const element = block.children.find(isElement);
    const lead = paragraphLead(element);
    if (lead?.role) {
      roles.set(id, lead.role);
      continue;
    }
    // Existing books may mark roles in the text rather than in the editor.
    const label = lead?.text.trim();
    const next = blockStarts[index + 1];
    if (label === "原书影像" || label === "插图待补") {
      if (DomUtils.existsOne((node) => node.name === "img", block.children)) continue;
      roles.set(id, "illustration-slot");
    } else if (isCommentary(lead)) {
      roles.set(id, "commentary");
    } else if (
      element?.name === "blockquote" ||
      lead?.label === "原文" || /^原文\s*[：:]/u.test(lead?.text ?? "") ||
      (lead?.fullyBold && isCommentary(paragraphLead(next?.children.find(isElement))))
    ) {
      roles.set(id, "original");
    }
  }

  // Adjacent pages share one text position. Scrolling opens the first page;
  // the other pages remain available through the image viewer's controls.
  let followsPreviousImage = false;
  for (const document of documents) {
    for (const node of [...document.children]) {
      if (!isElement(node) || !node.attribs["data-book-block"]) continue;
      const role = roles.get(node.attribs["data-book-block"]);
      if (role === "illustration-slot") {
        node.children = [];
        node.attribs.hidden = "";
        changed.add(document);
        continue;
      }
      const extracted = takeImages(node, scope);
      const hasWords = Boolean(DomUtils.textContent(node).trim());
      if (hasWords && !Object.hasOwn(node.attribs, "hidden")) hasReadingText = true;
      if (extracted.hasImages) {
        if (!hasWords) node.children = [];
        const reuseBlock = !hasWords && extracted.scans.length === 1;
        for (const scan of extracted.scans) {
          const anchor: ElementNode = reuseBlock ? node : parseDocument('<div class="book-block"></div>').children.find(isElement)!;
          if (anchor !== node) {
            // Keep text blocks addressable by the existing bookmark system.
            DomUtils.prepend(node, anchor);
          }
          anchor.attribs["data-classical-scan-anchor"] = String(scans.length);
          if (!followsPreviousImage) anchor.attribs["data-classical-scan-start"] = "";
          anchor.attribs["aria-hidden"] = "true";
          scans.push(scan);
          followsPreviousImage = true;
        }
        if (!hasWords && !reuseBlock) node.attribs.hidden = "";
        changed.add(document);
      }
      if (hasWords) followsPreviousImage = false;
      if (role) {
        node.attribs[`data-classical-${role}`] = "";
        changed.add(document);
      }
    }
  }

  return {
    fragments: documents.map((document, index) => changed.has(document)
      ? render(document, { encodeEntities: "utf8" })
      : fragments[index]),
    scans,
    hasReadingText,
  };
}

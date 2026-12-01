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

function scanPage(block: ElementNode, scope: ContentImageScope): ClassicalScanPage | undefined {
  const element = block.children.find(isElement);
  if (!element) return;
  const wrapper = element.name === "figure" || (element.name === "p" && !DomUtils.textContent(element).trim());
  const images = element.name === "img" ? [element] : wrapper
    ? element.children.filter(isElement).filter((child) => child.name === "img")
    : [];
  if (images.length !== 1) return;
  const [image] = images;
  const preview = image?.attribs.src;
  const original = preview && contentImageOriginal(preview, scope);
  if (!image || !preview || !original) return;
  const caption = element.name === "figure" ? element.children.filter(isElement).find((child) => child.name === "figcaption") : undefined;
  return { block: block.attribs["data-book-block"], preview, original, alt: image.attribs.alt ?? "", caption: caption && DomUtils.textContent(caption).trim() };
}

export function prepareClassicalBookLayout(fragments: readonly string[], scope: ContentImageScope = "public") {
  const documents = fragments.map((fragment) => parseDocument(fragment));
  const blocks = documents.flatMap((document) => document.children
    .filter(isElement)
    .filter((node) => Boolean(node.attribs["data-book-block"])));
  const blockStarts = blocks.filter((block) => block.attribs["data-book-offset"] === "0");
  const changed = new Set<ReturnType<typeof parseDocument>>();
  const roles = new Map<string, "original" | "commentary" | "illustration-slot">();
  const scanAnchors = new Map<string, number>();
  const scans: ClassicalScanPage[] = [];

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

  function addScan(block: ElementNode) {
    const scan = scanPage(block, scope);
    if (!scan) return;
    const id = block.attribs["data-book-block"];
    scanAnchors.set(id, scans.length);
    scans.push(scan);
    roles.set(id, "illustration-slot");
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
    if (element?.name === "img" && element.attribs["data-book-role"] === "scan") {
      addScan(block);
      continue;
    }

    // Existing books may mark roles in the text rather than in the editor.
    const label = lead?.text.trim();
    const next = blockStarts[index + 1];
    if (label === "原书影像" || label === "插图待补") {
      if (DomUtils.existsOne((node) => node.name === "img", block.children)) continue;
      roles.set(id, "illustration-slot");
      if (label === "原书影像" && next) addScan(next);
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

  for (const document of documents) {
    for (const node of document.children) {
      if (!isElement(node)) continue;
      const role = roles.get(node.attribs["data-book-block"]);
      if (!role) continue;
      if (role === "illustration-slot") {
        node.children = [];
        const pageIndex = scanAnchors.get(node.attribs["data-book-block"]);
        if (pageIndex !== undefined && node.attribs["data-book-offset"] === "0") {
          node.attribs["data-classical-scan-anchor"] = String(pageIndex);
          node.attribs["aria-hidden"] = "true";
        } else {
          node.attribs.hidden = "";
        }
      } else {
        node.attribs[`data-classical-${role}`] = "";
      }
      changed.add(document);
    }
  }

  return {
    fragments: documents.map((document, index) => changed.has(document)
      ? render(document, { encodeEntities: "utf8" })
      : fragments[index]),
    scans,
  };
}

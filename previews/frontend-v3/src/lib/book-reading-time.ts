import { DomUtils, parseDocument } from "htmlparser2";
import { readingTime } from "./utils";

export function bookChapterReadingTime(fragments: readonly string[], locale: string) {
  const text = fragments
    .flatMap((fragment) => parseDocument(fragment).children.map((node) => DomUtils.textContent(node)))
    .join(" ")
    .trim();
  return text ? readingTime(text, locale) : null;
}

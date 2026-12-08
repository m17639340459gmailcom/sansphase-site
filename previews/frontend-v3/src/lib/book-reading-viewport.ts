import { scrollToTarget } from "@/components/fx/lenis";

export const CLASSICAL_READING_PANE = "[data-classical-grid] > article";

export function comparisonReadingPane(element: Element | null) {
  return element?.closest<HTMLElement>(CLASSICAL_READING_PANE) ?? null;
}

export function hasIndependentReadingScroll(pane: HTMLElement | null): pane is HTMLElement {
  return pane !== null && getComputedStyle(pane).overflowY === "auto";
}

export function isAtBookReadingEnd(pane: HTMLElement) {
  return pane.scrollTop > 0 && pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 1;
}

const pageReadingTop = 150;
const paneReadingInset = 24;

export function bookReadingTop(pane: HTMLElement | null) {
  return hasIndependentReadingScroll(pane) ? pane.getBoundingClientRect().top + paneReadingInset : pageReadingTop;
}

export function visibleBookChapter(body: HTMLElement, atBookEnd = false) {
  const pane = comparisonReadingPane(body);
  const chapters = body.querySelectorAll<HTMLElement>("[data-continuous-book-text] > [data-book-chapter]");
  const line = bookReadingTop(pane) + 2;
  if (!(atBookEnd && hasIndependentReadingScroll(pane) && isAtBookReadingEnd(pane))) {
    for (const chapter of chapters) {
      if (chapter.getBoundingClientRect().bottom > line) return chapter;
    }
  }
  return chapters[chapters.length - 1];
}

export function scrollBookTo(pane: HTMLElement | null, position: DOMRect | HTMLElement, offset = 0) {
  const top = position instanceof HTMLElement ? position.getBoundingClientRect().top : position.top;
  const delta = top - bookReadingTop(pane) - offset;
  if (hasIndependentReadingScroll(pane)) {
    pane.scrollTo({ top: pane.scrollTop + delta, behavior: "instant" });
  } else {
    scrollToTarget(window.scrollY + delta, { immediate: true });
  }
}

export function captureBookReadingLine(pane: HTMLElement) {
  if (pane.scrollTop === 0) return null;
  const top = bookReadingTop(pane);
  const blocks = pane.querySelectorAll<HTMLElement>("[data-book-block]:not([hidden], [data-classical-scan-anchor])");
  const block = Array.from(blocks).find((item) => item.getBoundingClientRect().bottom > top);
  if (!block) return null;

  let target: HTMLElement | Range = block;
  const rect = block.getBoundingClientRect();
  if (rect.top < top) {
    // The first visible text can be halfway through a long paragraph.
    const content = block.firstElementChild ?? block;
    const styles = getComputedStyle(content);
    const x = content.getBoundingClientRect().left + parseFloat(styles.paddingLeft) + parseFloat(styles.borderLeftWidth) + 1;
    const caret = document.caretPositionFromPoint?.(x, top) ?? null;
    const range = caret ? document.createRange() : document.caretRangeFromPoint?.(x, top);
    if (caret && range) {
      range.setStart(caret.offsetNode, caret.offset);
      range.collapse(true);
    }
    if (range && range.startContainer.nodeType === Node.TEXT_NODE &&
      block.contains(range.startContainer) && range.getBoundingClientRect().height > 0) {
      target = range;
    }
  }
  return { target, offset: target.getBoundingClientRect().top - top };
}

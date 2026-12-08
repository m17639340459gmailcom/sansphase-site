"use client";

import { ChevronDown, ChevronLeft, ChevronRight, ScanLine } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ZoomImage } from "@/components/blog/zoom-image";
import { bookReadingTop, hasIndependentReadingScroll, isAtBookReadingEnd, scrollBookTo } from "@/lib/book-reading-viewport";
import type { ClassicalScanPage } from "@/lib/classical-book-layout";
import { useContinuousBookParts } from "./continuous-book-parts";
import { useActiveBookParts } from "./published-book-chapter-parts";

export function ClassicalScanPane({ id, pages: fullPages, labels }: {
  id: string;
  pages: readonly ClassicalScanPage[];
  labels: { title: string; empty: string; previous: string; next: string; loaded: string };
}) {
  const active = useActiveBookParts();
  const continuous = useContinuousBookParts();
  const chapter = continuous?.chapter;
  const atBookEnd = continuous?.atBookEnd ?? true;
  const pages = continuous?.scans ?? active?.parts.scans ?? fullPages;
  const panelId = useId();
  const viewer = useRef<HTMLElement>(null);
  const manualPosition = useRef<{ top: number; chapter: string | undefined } | null>(null);
  const pendingJump = useRef<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState<{ block: string; chapter: string | undefined }>();
  const pageIndex = Math.max(0, pages.findIndex(({ block }) => block === selection?.block && chapter === selection.chapter));
  const page = pages[pageIndex];
  const alt = page?.alt || labels.title;

  useEffect(() => {
    const pane = viewer.current?.parentElement?.querySelector<HTMLElement>(":scope > article") ?? null;
    if (!pane || pages.length < 2) return;
    const scope = chapter ? pane.querySelector(`[data-book-chapter="${CSS.escape(chapter)}"]`) : pane;
    if (!scope) return;
    const anchors = Array.from(scope.querySelectorAll<HTMLElement>("[data-classical-scan-start]"));
    let frame = 0;
    function update() {
      frame = 0;
      const independent = hasIndependentReadingScroll(pane);
      const manual = manualPosition.current;
      if (manual && manual.chapter === chapter && manual.top === (independent ? pane.scrollTop : window.scrollY)) return;
      manualPosition.current = null;
      const line = independent && atBookEnd && isAtBookReadingEnd(pane) ? pane.getBoundingClientRect().bottom : bookReadingTop(pane) + 2;
      const anchor = anchors.findLast((item) => item.getBoundingClientRect().top <= line);
      const block = pages[Number(anchor?.dataset.classicalScanAnchor ?? 0)]?.block;
      if (block) setSelection((current) => current?.block === block && current.chapter === chapter ? current : { block, chapter });
    }
    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }
    schedule();
    let width = pane.clientWidth;
    let height = pane.clientHeight;
    const resize = new ResizeObserver(() => {
      if (width === pane.clientWidth && height === pane.clientHeight) return;
      width = pane.clientWidth;
      height = pane.clientHeight;
      schedule();
    });
    resize.observe(pane);
    pane.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      resize.disconnect();
      pane.removeEventListener("scroll", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [atBookEnd, chapter, pages]);

  const jumpToPage = useCallback((index: number) => {
    const pane = viewer.current?.parentElement?.querySelector<HTMLElement>(":scope > article") ?? null;
    const scope = chapter ? pane?.querySelector(`[data-book-chapter="${CSS.escape(chapter)}"]`) : pane;
    const anchor = scope?.querySelector<HTMLElement>(`[data-classical-scan-anchor="${index}"]`);
    if (anchor && hasIndependentReadingScroll(pane)) {
      scrollBookTo(pane, anchor);
      manualPosition.current = { top: pane.scrollTop, chapter };
    } else {
      manualPosition.current = { top: window.scrollY, chapter };
    }
  }, [chapter]);

  useLayoutEffect(() => {
    if (!pendingJump.current || pendingJump.current !== page?.block) return;
    pendingJump.current = null;
    jumpToPage(pageIndex);
  }, [page?.block, selection, pageIndex, jumpToPage]);

  async function turnPage(delta: -1 | 1) {
    const index = pageIndex + delta;
    if (pages[index]) {
      jumpToPage(index);
      setSelection({ block: pages[index].block, chapter });
      return;
    }
    const pane = viewer.current?.parentElement?.querySelector<HTMLElement>(":scope > article") ?? null;
    manualPosition.current = { top: hasIndependentReadingScroll(pane) ? pane.scrollTop : window.scrollY, chapter };
    const destination = await active?.load(delta < 0 ? "earlier" : "later", true);
    if (destination) {
      pendingJump.current = destination;
      setSelection({ block: destination, chapter });
    }
  }

  const remaining = Boolean(active?.earlier || active?.later);
  const busy = Boolean(active?.loading);
  const blocked = Boolean(active?.problem && active.problem.status !== "retry");

  return (
    <aside id={id} ref={viewer} aria-label={labels.title} data-classical-scan>
      <button type="button" data-classical-scan-toggle aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(!expanded)}>
        <ScanLine aria-hidden className="size-4" />
        {labels.title}
        <ChevronDown aria-hidden className="ms-auto size-4" />
      </button>
      <div id={panelId} data-classical-scan-content>
        <header data-classical-scan-header><h2>{labels.title}</h2></header>
        <div data-classical-scan-stage>
          {page ? (
            <div data-classical-scan-image>
              <ZoomImage key={page.block} src={page.original} alt={alt} caption={page.caption}
                controls imageGestures showZoomIcon={false} className="size-full">
                <Image src={page.preview} alt={alt} unoptimized fill sizes="(min-width: 1024px) 36vw, 85vw" className="object-contain" />
              </ZoomImage>
            </div>
          ) : <p>{labels.empty}</p>}
        </div>
        {(page || remaining) && (
          <>
            {page?.caption && <p className="px-3 pt-2 text-center text-xs">{page.caption}</p>}
            <div data-classical-scan-controls aria-busy={busy}>
              <button type="button" data-classical-scan-previous aria-label={labels.previous} title={labels.previous} disabled={busy || (pageIndex === 0 && (!active?.earlier || blocked))} onClick={() => void turnPage(-1)}>
                <ChevronLeft aria-hidden className="size-4" />
              </button>
              <span data-classical-scan-page aria-live="polite" title={remaining ? labels.loaded : undefined}>{page ? `${pageIndex + 1} / ${pages.length}` : "—"}</span>
              <button type="button" data-classical-scan-next aria-label={labels.next} title={labels.next} disabled={busy || (pageIndex + 1 >= pages.length && (!active?.later || blocked))} onClick={() => void turnPage(1)}>
                <ChevronRight aria-hidden className="size-4" />
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { scrollToTarget } from "@/components/fx/lenis";
import { bookReadingTop, comparisonReadingPane, hasIndependentReadingScroll, scrollBookTo, visibleBookChapter } from "@/lib/book-reading-viewport";
import { prepareClassicalBookLayout } from "@/lib/classical-book-layout";
import { PUBLISHED_BOOK_BODY_ID } from "@/lib/site-book-position";
import { readBrowserBookPart } from "@/lib/site-books";
import type { InitialBookPart } from "./published-book-chapter-parts";

type Chapter = { id: string; title: string };
type Section = { start: number; label: string };
type Direction = "before" | "after" | "jump";
type Problem = "retry" | "sign-in" | "vip-required" | "changed";
type LoadFailure = { index: number; direction: Direction; status: Problem };
type Labels = Record<Problem | "loading" | "reload", string>;
export type ContinuousBook = { chapterIndex: number; sections: readonly Section[] };

function prepareChapter(index: number, html: string) {
  const { fragments, scans } = prepareClassicalBookLayout([html]);
  return { index, html: fragments[0], scans };
}

const continuousParts = createContext<{
  chapter: string;
  scans: ReturnType<typeof prepareChapter>["scans"];
  atBookEnd: boolean;
  directory: { id: string; label: string; active: boolean; jump: () => void }[];
  body: ReactNode;
} | null>(null);

function ContinuousLoadFeedback({ direction, loading, problem, labels, load }: {
  direction: Direction;
  loading: Direction | null;
  problem: LoadFailure | null;
  labels: Labels;
  load: (index: number, direction: Direction) => Promise<void>;
}) {
  if (loading === direction) return <p role="status" className="text-sm text-muted">{labels.loading}</p>;
  if (problem?.direction !== direction) return null;
  return <div className="my-3 text-sm">
    {problem.status !== "retry" && <p role="status" className="text-muted">{labels[problem.status]}</p>}
    <button type="button" className="min-h-11 text-accent hover:underline"
      onClick={() => problem.status === "retry" ? void load(problem.index, direction) : window.location.reload()}>
      {problem.status === "retry" ? labels.retry : labels.reload}
    </button>
  </div>;
}

export function useContinuousBookParts() {
  return useContext(continuousParts);
}

export function ContinuousBookParts({ initial, chapters, book, labels, children }: {
  initial: InitialBookPart;
  chapters: readonly Chapter[];
  book: ContinuousBook;
  labels: Labels;
  children: ReactNode;
}) {
  const { slug, revision } = initial;
  const [loaded, setLoaded] = useState(() => [prepareChapter(book.chapterIndex, initial.html)]);
  const [activeIndex, setActiveIndex] = useState(book.chapterIndex);
  const [loading, setLoading] = useState<Direction | null>(null);
  const [problem, setProblem] = useState<LoadFailure | null>(null);
  const request = useRef<AbortController | null>(null);
  const before = useRef<HTMLDivElement>(null);
  const after = useRef<HTMLDivElement>(null);
  const backtracking = useRef(false);
  const jump = useRef<string | null>(null);
  const keep = useRef<{ element: HTMLElement; top: number } | null>(null);
  const first = loaded[0].index;
  const last = loaded[loaded.length - 1].index;
  const atBookEnd = last === chapters.length - 1;

  useEffect(() => () => request.current?.abort(), []);

  useLayoutEffect(() => {
    const body = document.getElementById(PUBLISHED_BOOK_BODY_ID);
    const pane = comparisonReadingPane(body);
    if (jump.current && body) {
      const destination = body.querySelector<HTMLElement>(`[data-book-chapter="${CSS.escape(jump.current)}"]`);
      if (destination) scrollBookTo(pane, destination);
    }
    jump.current = null;
    const position = keep.current;
    keep.current = null;
    if (!position?.element.isConnected) return;
    const shift = position.element.getBoundingClientRect().top - position.top;
    if (shift) {
      // Keep the same text in view when the preceding chapter is inserted.
      if (hasIndependentReadingScroll(pane)) pane.scrollTo({ top: pane.scrollTop + shift, behavior: "instant" });
      else scrollToTarget(window.scrollY + shift, { immediate: true });
    }
  }, [loaded]);

  const load = useCallback(async (index: number, direction: Direction) => {
    const item = chapters[index];
    if (!item || (request.current && direction !== "jump")) return;
    request.current?.abort();
    request.current = null;
    setProblem(null);
    if (direction === "jump") backtracking.current = false;
    if (direction === "jump" && index >= first && index <= last) {
      setLoading(null);
      const destination = document.querySelector<HTMLElement>(`#${PUBLISHED_BOOK_BODY_ID} [data-book-chapter="${CSS.escape(item.id)}"]`);
      if (destination) scrollBookTo(comparisonReadingPane(destination), destination);
      setActiveIndex(index);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setLoading(direction);
    try {
      const result = await readBrowserBookPart(slug, revision, { id: item.id, parts: 1 }, 0,
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
      if (controller.signal.aborted) return;
      if (result.status !== "ready") {
        setProblem({ index, direction, status: result.status });
        return;
      }
      const addition = prepareChapter(index, result.html);
      if (direction === "jump") {
        jump.current = item.id;
        setActiveIndex(index);
        setLoaded([addition]);
      } else {
        if (direction === "before") {
          const element = document.getElementById(PUBLISHED_BOOK_BODY_ID)?.querySelector<HTMLElement>("[data-book-chapter]");
          if (element) {
            const top = Math.min(element.getBoundingClientRect().top, bookReadingTop(comparisonReadingPane(element)));
            keep.current = { element, top };
          }
        }
        setLoaded((current) => direction === "before" ? [addition, ...current] : [...current, addition]);
      }
    } catch {
      if (!controller.signal.aborted) setProblem({ index, direction, status: "retry" });
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(null);
      }
    }
  }, [chapters, first, last, revision, slug]);

  useEffect(() => {
    const body = document.getElementById(PUBLISHED_BOOK_BODY_ID);
    if (!body) return;
    const pane = comparisonReadingPane(body);
    const readingSurface = pane ?? body;
    const scrollPosition = () => hasIndependentReadingScroll(pane) ? pane.scrollTop : window.scrollY;
    let previousTop = scrollPosition();
    let touchY: number | undefined;
    let frame = 0;
    const observe = () => {
      frame = 0;
      const current = visibleBookChapter(body, atBookEnd);
      if (current) setActiveIndex(Number(current.dataset.bookChapterIndex));
      if (loading || problem) return;
      const viewport = hasIndependentReadingScroll(pane) ? pane.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const near = (marker: HTMLDivElement | null) => {
        if (!marker) return false;
        const { top } = marker.getBoundingClientRect();
        return top >= viewport.top - 180 && top <= viewport.bottom + 180;
      };
      if (last + 1 < chapters.length && near(after.current)) void load(last + 1, "after");
      else if (first > 0 && backtracking.current && near(before.current)) void load(first - 1, "before");
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(observe); };
    const onScroll = () => {
      const top = scrollPosition();
      if (top !== previousTop) backtracking.current = top < previousTop;
      previousTop = top;
      schedule();
    };
    const onWheel = (event: WheelEvent) => {
      backtracking.current = event.deltaY < 0;
      schedule();
    };
    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches.length === 1 ? event.touches[0].clientY : undefined;
    };
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 1) { touchY = undefined; return; }
      if (touchY === undefined) return;
      const y = event.touches[0].clientY;
      if (Math.abs(y - touchY) < 8) return;
      // At the top of an old chapter URL a swipe may not emit a scroll event.
      backtracking.current = y > touchY;
      touchY = y;
      schedule();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home"].includes(event.key)) {
        backtracking.current = true;
        schedule();
      }
    };
    schedule();
    pane?.addEventListener("scroll", onScroll, { passive: true });
    readingSurface.addEventListener("wheel", onWheel, { passive: true });
    readingSurface.addEventListener("touchstart", onTouchStart, { passive: true });
    readingSurface.addEventListener("touchmove", onTouchMove, { passive: true });
    pane?.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      pane?.removeEventListener("scroll", onScroll);
      readingSurface.removeEventListener("wheel", onWheel);
      readingSurface.removeEventListener("touchstart", onTouchStart);
      readingSurface.removeEventListener("touchmove", onTouchMove);
      pane?.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", schedule);
    };
  }, [atBookEnd, chapters.length, first, last, load, loading, problem]);

  const active = loaded.find(({ index }) => index === activeIndex) ?? loaded[0];
  const section = book.sections.findLast(({ start }) => start <= active.index);
  const directory = book.sections.map(({ start, label }) => ({
    id: chapters[start].id, label, active: start === section?.start, jump: () => void load(start, "jump"),
  }));
  const feedback = { loading, problem, labels, load };
  const body = <>
    <ContinuousLoadFeedback direction="jump" {...feedback} />
    <div data-continuous-book-text>
      {first > 0 && <div ref={before}><ContinuousLoadFeedback direction="before" {...feedback} /></div>}
      {loaded.map(({ index, html }) => {
        const { id, title } = chapters[index];
        return <section key={id} data-book-chapter={id} data-book-chapter-index={index}>
          <h2>{title}</h2>
          <div className="contents" data-book-part={0} dangerouslySetInnerHTML={{ __html: html }} />
        </section>;
      })}
      {!atBookEnd && <div ref={after}><ContinuousLoadFeedback direction="after" {...feedback} /></div>}
    </div>
  </>;

  return <continuousParts.Provider value={{ chapter: chapters[active.index].id, scans: active.scans, atBookEnd, directory, body }}>
    {children}
  </continuousParts.Provider>;
}

export function ContinuousBookDirectory({ className }: { className: string }) {
  const active = useContinuousBookParts();
  return <ol>{active?.directory.map(({ id, label, active: selected, jump }) => <li key={id}>
    <button type="button" className={className} data-dao-section={id} aria-current={selected ? "location" : undefined} onClick={jump}>
      {label}
    </button>
  </li>)}</ol>;
}

export function ContinuousBookContent() {
  return useContinuousBookParts()?.body;
}

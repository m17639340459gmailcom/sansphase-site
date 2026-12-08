"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { scrollToTarget } from "@/components/fx/lenis";
import { comparisonReadingPane, hasIndependentReadingScroll } from "@/lib/book-reading-viewport";
import { prepareClassicalBookLayout, type ClassicalScanPage } from "@/lib/classical-book-layout";
import { PUBLISHED_BOOK_BODY_ID } from "@/lib/site-book-position";
import { readBrowserBookPart } from "@/lib/site-books";

export type InitialBookPart = { slug: string; chapter: string; revision: string; index: number; count: number; html: string; followingHtml?: string };
type Direction = "earlier" | "later";
type Result = "ready" | "retry" | "sign-in" | "vip-required" | "changed";
type Labels = Record<Direction | "loading" | "retry" | "reload" | Exclude<Result, "ready" | "retry">, string>;
type RatedParts = { first: number; raw: string[]; rendered: readonly string[]; scans: readonly ClassicalScanPage[] };
type ActiveParts = {
  parts: RatedParts;
  earlier: boolean;
  later: boolean;
  loading: Direction | null;
  problem: { direction: Direction; status: Exclude<Result, "ready"> } | null;
  load: (direction: Direction, findScan?: boolean) => Promise<string | undefined>;
};

const activeParts = createContext<ActiveParts | null>(null);

export function useActiveBookParts() {
  return useContext(activeParts);
}

function formatParts(first: number, raw: string[], classical: boolean): RatedParts {
  const layout = classical ? prepareClassicalBookLayout(raw) : undefined;
  return { first, raw, rendered: layout?.fragments ?? raw, scans: layout?.scans ?? [] };
}

export function PublishedBookChapterParts({ initial, classical, children }: {
  initial: InitialBookPart;
  classical: boolean;
  children: ReactNode;
}) {
  const [parts, setParts] = useState(() => formatParts(initial.index,
    initial.followingHtml === undefined ? [initial.html] : [initial.html, initial.followingHtml], classical));
  const current = useRef(parts);
  const request = useRef<AbortController | null>(null);
  const savedPosition = useRef<{ element: HTMLElement; selector: string; top: number } | null>(null);
  const [loading, setLoading] = useState<Direction | null>(null);
  const [problem, setProblem] = useState<ActiveParts["problem"]>(null);

  useEffect(() => () => request.current?.abort(), []);

  useLayoutEffect(() => {
    const position = savedPosition.current;
    savedPosition.current = null;
    if (!position) return;
    const element = position.element.isConnected ? position.element :
      document.getElementById(PUBLISHED_BOOK_BODY_ID)?.querySelector<HTMLElement>(position.selector);
    if (!element) return;
    const delta = element.getBoundingClientRect().top - position.top;
    const pane = comparisonReadingPane(element);
    if (hasIndependentReadingScroll(pane)) pane.scrollTop += delta;
    else if (delta) scrollToTarget(window.scrollY + delta, { immediate: true });
  }, [parts]);

  const load = useCallback(async (direction: Direction, findScan = false) => {
    if (request.current || (problem && problem.status !== "retry")) return;
    const { first, raw, scans } = current.current;
    const preceding = direction === "earlier";
    const index = preceding ? first - 1 : first + raw.length;
    if (index < 0 || index >= initial.count) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(direction);
    setProblem(null);
    try {
      const result = await readBrowserBookPart(initial.slug, initial.revision, { id: initial.chapter, parts: initial.count }, index,
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
      if (controller.signal.aborted) return;
      if (result.status !== "ready") {
        setProblem({ direction, status: result.status });
        return;
      }
      if (preceding) {
        const element = document.getElementById(PUBLISHED_BOOK_BODY_ID)?.querySelector<HTMLElement>("[data-book-block][data-book-offset]:not([hidden], [data-classical-scan-anchor])");
        if (element) {
          const { bookBlock = "", bookOffset = "" } = element.dataset;
          const selector = `[data-book-block="${CSS.escape(bookBlock)}"][data-book-offset="${CSS.escape(bookOffset)}"]`;
          savedPosition.current = { element, selector, top: element.getBoundingClientRect().top };
        }
      }
      const expanded = preceding ? formatParts(index, [result.html, ...raw], classical) : formatParts(first, [...raw, result.html], classical);
      current.current = expanded;
      setParts(expanded);
      if (!findScan) return;
      const knownScans = new Set(scans.map(({ block }) => block));
      const unseen = ({ block }: ClassicalScanPage) => !knownScans.has(block);
      return (preceding ? expanded.scans.findLast(unseen) : expanded.scans.find(unseen))?.block;
    } catch {
      if (!controller.signal.aborted) setProblem({ direction, status: "retry" });
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setLoading(null);
    }
  }, [classical, initial.chapter, initial.count, initial.revision, initial.slug, problem]);

  return <activeParts.Provider value={{ parts, earlier: parts.first > 0, later: parts.first + parts.raw.length < initial.count, loading, problem, load }}>
    {children}
  </activeParts.Provider>;
}

export function ActiveBookPartContent({ labels }: { labels: Labels }) {
  const active = useActiveBookParts();
  const more = useRef<HTMLButtonElement>(null);
  const { load, later, problem, loading, parts } = active ?? {};

  useEffect(() => {
    const button = more.current;
    if (!button || !load || !later || problem || loading) return;
    const pane = comparisonReadingPane(button);
    let armed = false;
    let frame = 0;
    const schedule = () => {
      if (!armed || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const edge = hasIndependentReadingScroll(pane) ? pane.getBoundingClientRect().bottom : window.innerHeight;
        if (button.getBoundingClientRect().top <= edge + 144) void load("later");
      });
    };
    const activate = (event: Event) => {
      if (hasIndependentReadingScroll(pane) && event.target instanceof Node && !pane.contains(event.target)) return;
      armed = true;
      schedule();
    };
    window.addEventListener("wheel", activate, { passive: true });
    window.addEventListener("touchmove", activate, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true });
    pane?.addEventListener("scroll", schedule, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("wheel", activate);
      window.removeEventListener("touchmove", activate);
      window.removeEventListener("scroll", schedule);
      pane?.removeEventListener("scroll", schedule);
    };
  }, [later, load, loading, parts, problem]);

  if (!active) return null;
  function continuation(direction: Direction) {
    const status = active?.problem?.direction === direction ? active.problem.status : undefined;
    const reopen = status && status !== "retry";
    return <div className="my-4 text-sm">
      {reopen && <p role="status" className="text-muted">{labels[status]}</p>}
      <button type="button" ref={direction === "later" ? more : undefined} data-book-continue={direction}
        className="min-h-11 text-accent hover:underline disabled:text-muted" disabled={Boolean(active?.loading)}
        onClick={() => reopen ? window.location.reload() : void active?.load(direction)}>
        {active?.loading === direction ? labels.loading : reopen ? labels.reload : labels[status ?? direction]}
      </button>
    </div>;
  }

  return <>
    {active.earlier && continuation("earlier")}
    {active.parts.rendered.map((html, offset) => {
      const index = active.parts.first + offset;
      return <div key={index} className="contents" data-book-part={index} dangerouslySetInnerHTML={{ __html: html }} />;
    })}
    {active.later && continuation("later")}
  </>;
}

"use client";

import { BookOpen, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { comparisonReadingPane } from "@/lib/book-reading-viewport";
import { PUBLISHED_BOOK_BODY_ID, type SiteBookPosition } from "@/lib/site-book-position";
import { createSectionPositionTracker } from "@/shared/site/section-reading-position.mjs";

export type BookDirectorySection = SiteBookPosition & { title: string; level: number; href: string; part?: number };

export function BookDirectoryPane({ chapterId, headings, title, collapsible = false, headingAction, children }: {
  chapterId?: string;
  headings?: readonly BookDirectorySection[];
  title: string;
  collapsible?: boolean;
  headingAction?: ReactNode;
  children: ReactNode;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const directoryId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const content = document.getElementById(PUBLISHED_BOOK_BODY_ID);
    const sidebar = pane.current;
    if (!content || !sidebar || !chapterId) return;

    const chapter = { id: chapterId, headings };
    const tracker = createSectionPositionTracker({
      content,
      sidebar,
      scrollPane: comparisonReadingPane(content),
      headingSelector: "h2, h3, h4",
      getChapter: () => chapter,
      getFirstPart: () => Number(content.querySelector<HTMLElement>("[data-book-part]")?.dataset.bookPart ?? 0),
    });
    tracker.refresh();
    const observer = new MutationObserver(tracker.refresh);
    observer.observe(content, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      tracker.destroy();
    };
  }, [chapterId, headings]);

  const heading = (
    <p className={`mb-2 shrink-0 items-center gap-2 px-3 py-2 text-sm font-medium ${collapsible ? "hidden lg:flex" : "flex"}`}>
      <BookOpen aria-hidden className="size-4 text-accent" />
      {title}
    </p>
  );

  return <>
    {collapsible ? (
      <div data-classical-directory-heading>
        {heading}
        {headingAction}
        <button
          type="button"
          className="w-full justify-start text-sm font-medium"
          aria-controls={directoryId}
          aria-expanded={open}
          data-classical-directory-toggle
          onClick={() => setOpen((current) => !current)}
        >
          <BookOpen aria-hidden className="size-4" />
          {title}
          <ChevronDown aria-hidden className={`ms-auto size-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
    ) : heading}
    <div
      ref={pane}
      id={collapsible ? directoryId : undefined}
      className="min-h-0 lg:overflow-y-auto"
      data-book-directory
      data-lenis-prevent
    >
      {children}
    </div>
  </>;
}

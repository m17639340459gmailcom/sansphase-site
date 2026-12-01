"use client";

import { Image, ImageOff } from "lucide-react";
import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { captureBookReadingLine, hasIndependentReadingScroll, isAtBookReadingEnd, scrollBookTo } from "@/lib/book-reading-viewport";

export function ClassicalScanVisibility({ paneId, show, hide }: { paneId: string; show: string; hide: string }) {
  const [expanded, setExpanded] = useState(true);
  const pending = useRef<{
    pane: HTMLElement;
    atEnd: boolean;
    anchor: ReturnType<typeof captureBookReadingLine>;
  } | null>(null);
  const label = expanded ? hide : show;
  const Icon = expanded ? ImageOff : Image;

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    const pane = event.currentTarget.closest("[data-classical-grid]")?.querySelector<HTMLElement>(":scope > article") ?? null;
    if (hasIndependentReadingScroll(pane)) {
      const atEnd = isAtBookReadingEnd(pane);
      pending.current = { pane, atEnd, anchor: atEnd ? null : captureBookReadingLine(pane) };
    }
    setExpanded((current) => !current);
  }

  useLayoutEffect(() => {
    const position = pending.current;
    pending.current = null;
    if (position?.atEnd) {
      position.pane.scrollTo({ top: position.pane.scrollHeight, behavior: "instant" });
    } else if (position?.anchor) {
      scrollBookTo(position.pane, position.anchor.target.getBoundingClientRect(), position.anchor.offset);
    }
  }, [expanded]);

  return (
    <button
      type="button"
      aria-label={label}
      aria-controls={paneId}
      aria-expanded={expanded}
      data-classical-scan-visibility
      onClick={toggle}
      className="group/scan-toggle relative ms-auto hidden size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-[var(--classical-highlight)] hover:text-[var(--classical-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--classical-accent)] lg:grid"
    >
      <Icon aria-hidden className="size-4" />
      <span aria-hidden className="pointer-events-none absolute end-0 top-full z-10 mt-1 whitespace-nowrap rounded border border-line bg-bg-elevated px-2 py-1 text-xs text-fg opacity-0 group-hover/scan-toggle:opacity-100 group-focus-visible/scan-toggle:opacity-100">
        {label}
      </span>
    </button>
  );
}

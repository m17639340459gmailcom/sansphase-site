"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { scrollToTarget } from "@/components/fx/lenis";
import { CLASSICAL_READING_PANE } from "@/lib/book-reading-viewport";

export function ReadingEntryScroll({ positioned = false, comparison = false }: {
  positioned?: boolean;
  comparison?: boolean;
}) {
  const pathname = usePathname();

  useLayoutEffect(() => {
    if (positioned || window.location.hash) return;
    const address = window.location.href;
    const reset = () => {
      if (window.location.href !== address) return;
      if (comparison) {
        document.querySelector<HTMLElement>(CLASSICAL_READING_PANE)?.scrollTo({ top: 0, behavior: "instant" });
      }
      scrollToTarget(0, { immediate: true });
    };
    reset();

    // A reload can restore the previous viewport after the reader hydrates.
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type !== "reload" || navigation.name !== address || document.readyState === "complete") return;
    let frame = 0;
    const afterLoad = () => { frame = requestAnimationFrame(reset); };
    window.addEventListener("pageshow", afterLoad, { once: true });
    return () => {
      window.removeEventListener("pageshow", afterLoad);
      cancelAnimationFrame(frame);
    };
  }, [pathname, positioned, comparison]);

  return null;
}

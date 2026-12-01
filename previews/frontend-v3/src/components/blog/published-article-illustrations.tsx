"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { createBookImageViewer } from "@/shared/site/book-image-viewer.mjs";
import styles from "./published-article-illustrations.module.css";

// Keep the original same-origin content endpoint and its preview grant, dropping only the width.
const publishedMedia = /^(\/api\/media\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\?w=\d+&view=content(&preview=[\w.-]+)?$/i;

export function PublishedArticleIllustrations({ bodyId, localSample = false }: { bodyId: string; localSample?: boolean }) {
  const locale = useLocale();
  const t = useTranslations("FX.blog");
  useEffect(() => {
    const body = document.getElementById(bodyId);
    if (!body) return;
    const originals = new Map<HTMLImageElement, string>();
    for (const image of body.querySelectorAll("img")) {
      const src = image.getAttribute("src") ?? "";
      const match = publishedMedia.exec(src);
      const source = match ? `${match[1]}?view=content${match[2] ?? ""}` : localSample && src.startsWith("data:image/webp;base64,") ? src : null;
      if (!source || image.closest("a")) continue;
      originals.set(image, source);
      image.classList.add(styles.trigger);
      image.tabIndex = 0;
      image.setAttribute("role", "button");
      image.setAttribute("aria-haspopup", "dialog");
      image.setAttribute("aria-label", image.alt ? `${image.alt} · ${t("zoomImage")}` : t("zoomImage"));
    }
    if (!originals.size) return;

    const viewer = createBookImageViewer(body, { english: locale === "en", className: styles.viewer });
    const notifyDialog = () => document.dispatchEvent(new Event("site:dialog-change"));
    const open = (event: MouseEvent | KeyboardEvent) => {
      if (!(event.target instanceof HTMLImageElement)) return;
      const source = originals.get(event.target);
      if (!source || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (event instanceof MouseEvent && event.button !== 0)) return;
      event.preventDefault();
      viewer.open(event.target, { source, opener: event.target });
      document.querySelector(`dialog.${styles.viewer}[open]`)?.addEventListener("close", notifyDialog, { once: true });
      notifyDialog();
    };
    const keydown = (event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") open(event); };
    body.addEventListener("click", open);
    body.addEventListener("keydown", keydown);
    return () => {
      const wasOpen = viewer.active;
      viewer.destroy();
      if (wasOpen) notifyDialog();
      body.removeEventListener("click", open);
      body.removeEventListener("keydown", keydown);
      for (const image of originals.keys()) {
        image.classList.remove(styles.trigger);
        for (const attribute of ["tabindex", "role", "aria-haspopup", "aria-label"]) image.removeAttribute(attribute);
      }
    };
  }, [bodyId, locale, localSample, t]);
  return null;
}

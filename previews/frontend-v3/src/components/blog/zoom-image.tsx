"use client";

import { ArrowUpRight, Maximize2, Minus, Plus, Scan, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { fitImageBox, zoomImageBox, type ZoomImageBox } from "@/lib/image-zoom-geometry";
import { clamp, cn } from "@/lib/utils";

const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const EASE_IN_OUT = "cubic-bezier(0.76, 0, 0.24, 1)";
const ZOOM_LEVELS = [1, 1.5, 2, 3, 4] as const;
const LAST_ZOOM_LEVEL = ZOOM_LEVELS.length - 1;
const WHEEL_STEP_PIXELS = 40;
const DRAG_THRESHOLD_PIXELS = 6;

type Zoom = { preview: string; ratio: number; width: number; height: number };
type ZoomControls = { zoomIn: string; zoomOut: string; reset?: string };
type Offset = { x: number; y: number };

function viewerBounds(area: HTMLElement, footerHeight: number) {
  const width = area.clientWidth;
  const height = area.clientHeight;
  const padX = width < 640 ? 12 : 56;
  const padY = Math.max(width < 640 ? 68 : 80, footerHeight + 12);
  return {
    area: { width, height },
    available: { width: Math.max(1, width - padX * 2), height: Math.max(1, height - padY * 2) },
  };
}

function visibleImageBox(image: HTMLImageElement, fallbackRatio: number): ZoomImageBox {
  const frame = image.getBoundingClientRect();
  if (!frame.width || !frame.height || getComputedStyle(image).objectFit !== "contain") return frame;
  const ratio = image.naturalWidth && image.naturalHeight ? image.naturalWidth / image.naturalHeight : fallbackRatio;
  const { width, height } = fitImageBox(frame, ratio, frame.width);
  return { width, height, left: frame.left + (frame.width - width) / 2, top: frame.top + (frame.height - height) / 2 };
}

/** Align image centers and preserve the aspect ratio throughout the flight. */
function invert(from: ZoomImageBox, to: ZoomImageBox) {
  const scale = Math.min(from.width / to.width, from.height / to.height);
  const x = from.left - to.left + (from.width - to.width * scale) / 2;
  const y = from.top - to.top + (from.height - to.height * scale) / 2;
  return `translate(${x}px, ${y}px) scale(${scale})`;
}

function applyBox(element: HTMLElement, box: ZoomImageBox) {
  element.style.left = `${box.left}px`;
  element.style.top = `${box.top}px`;
  element.style.width = `${box.width}px`;
  element.style.height = `${box.height}px`;
}

/**
 * Click-to-zoom for an inline image: the picture flies (FLIP) from its place in the article to a
 * fitted, uncropped lightbox in a modal <dialog>, then back on Esc / click / scroll. Modified
 * clicks still open the original file, which is also the no-JS fallback.
 */
export function ZoomImage({
  src,
  alt,
  caption,
  children,
  className,
  controls,
  imageGestures = false,
  showZoomIcon = true,
}: {
  /** The original file, shown at full resolution once zoomed. */
  src: string;
  alt: string;
  caption?: string;
  children: ReactNode;
  className?: string;
  /** Enable additional magnification and dragging for detail images. */
  controls?: ZoomControls | true;
  /** With zoom controls, a click on the enlarged image closes it and the wheel changes magnification. */
  imageGestures?: boolean;
  showZoomIcon?: boolean;
}) {
  const t = useTranslations("FX.blog");
  const cursor = useTranslations("FX.common.cursor");
  const lightbox = useTranslations("FX.projects.lightbox");
  const zoomControls = controls === true ? { zoomIn: lightbox("zoomIn"), zoomOut: lightbox("zoomOut"), reset: lightbox("reset") } : controls;
  const trigger = useRef<HTMLAnchorElement>(null);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const onClosed = useCallback(() => setZoom(null), []);

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const image = trigger.current?.querySelector("img");
    if (!image) return;
    const rect = image.getBoundingClientRect();
    const width = image.naturalWidth || rect.width;
    const height = image.naturalHeight || rect.height;
    if (width <= 0 || height <= 0) return;
    event.preventDefault();
    setZoom({ preview: image.currentSrc || src, ratio: width / height, width, height });
  };

  return (
    <>
      <a
        ref={trigger}
        href={src}
        target="_blank"
        download={controls && src.startsWith("data:") ? "" : undefined}
        rel="noopener noreferrer"
        onClick={onClick}
        aria-haspopup="dialog"
        aria-label={alt ? `${alt} · ${t("zoomImage")}` : t("zoomImage")}
        data-cursor-text={cursor("view")}
        className={cn("relative block cursor-zoom-in", showZoomIcon && "group/zoom", className)}
      >
        {children}
        {showZoomIcon && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-3 grid h-9 w-9 scale-75 place-items-center rounded-full border border-line bg-bg-elevated/85 text-fg opacity-0 shadow-soft backdrop-blur transition-[opacity,scale] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-focus-visible/zoom:scale-100 group-focus-visible/zoom:opacity-100 pointer-fine:group-hover/zoom:scale-100 pointer-fine:group-hover/zoom:opacity-100"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </span>
        )}
      </a>
      {zoom &&
        createPortal(
          <ZoomDialog trigger={trigger} zoom={zoom} src={src} alt={alt} caption={caption} controls={zoomControls}
            imageGestures={Boolean(zoomControls) && imageGestures} onClosed={onClosed} />,
          document.body,
        )}
    </>
  );
}

function ZoomDialog({
  trigger,
  zoom,
  src,
  alt,
  caption,
  controls,
  imageGestures,
  onClosed,
}: {
  trigger: RefObject<HTMLAnchorElement | null>;
  zoom: Zoom;
  src: string;
  alt: string;
  caption?: string;
  controls?: ZoomControls;
  imageGestures: boolean;
  onClosed: () => void;
}) {
  const t = useTranslations("FX.blog");
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const chrome = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const requestClose = useRef<(() => void) | null>(null);
  const changeZoom = useRef<((direction: -1 | 1 | "fit") => void) | null>(null);
  const [zoomLevel, setZoomLevel] = useState(0);
  const [resolution, setResolution] = useState({ width: zoom.width, height: zoom.height });
  const interactive = Boolean(controls);

  useLayoutEffect(() => {
    const node = dialog.current;
    const img = image.current;
    const back = scrim.current;
    const hud = chrome.current;
    const origin = trigger.current?.querySelector("img");
    if (!node || !img || !back || !hud || !origin) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root = document.documentElement;
    const saved = { overflow: root.style.overflow, gutter: root.style.scrollbarGutter, x: window.scrollX, y: window.scrollY };
    let closing = false;
    let finished = false;
    let level = 0;
    let pan: Offset = { x: 0, y: 0 };
    let picture = { width: zoom.width, height: zoom.height, ratio: zoom.ratio };
    let drag: { id: number; x: number; y: number; pan: Offset } | null = null;
    let dragged = false;
    let wheelPixels = 0;
    let lastWheelTime = 0;
    let frame = 0;
    let imageMotion: Animation | undefined;

    const start = visibleImageBox(origin, zoom.ratio);
    // Reserve a gutter only when the page already has one. The desktop book reader scrolls inside a column.
    if (window.innerWidth > root.clientWidth && getComputedStyle(root).scrollbarGutter === "auto") {
      root.style.scrollbarGutter = "stable";
    }
    root.style.overflow = "hidden";
    node.showModal();
    const measureViewer = () => viewerBounds(node, interactive ? footer.current?.offsetHeight ?? 0 : 0);
    let { area, available } = measureViewer();
    let fit = fitImageBox(available, picture.ratio, picture.width);
    let box = zoomImageBox(area, available, fit, 1, pan);
    const draw = () => {
      box = zoomImageBox(area, available, fit, ZOOM_LEVELS[level], pan);
      pan = { x: box.left - (area.width - box.width) / 2, y: box.top - (area.height - box.height) / 2 };
      applyBox(img, box);
    };
    const flyFrom = (from: ZoomImageBox, duration: number) => {
      imageMotion = img.animate([{ transform: invert(from, box) }, { transform: "none" }], { duration, easing: EASE });
    };
    const animateZoom = () => {
      const current = reduced ? null : img.getBoundingClientRect();
      imageMotion?.cancel();
      draw();
      if (current) flyFrom(current, 200);
    };
    applyBox(img, box);
    closeButton.current?.focus({ preventScroll: true });
    origin.style.visibility = "hidden";
    document.dispatchEvent(new Event("site:dialog-change"));

    let openingBack: Animation | undefined;
    let openingHud: Animation | undefined;
    if (!reduced) {
      if (start.width && start.height) flyFrom(start, 620);
      openingBack = back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: "ease-out" });
      openingHud = hud.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], {
        duration: 480,
        delay: 260,
        easing: EASE,
        fill: "backwards",
      });
    }

    if (zoom.preview !== src) {
      const full = new Image();
      full.src = src;
      full.decode().then(
        () => {
          if (closing || finished) return;
          img.src = src;
          if (interactive && full.naturalWidth && full.naturalHeight) {
            picture = { width: full.naturalWidth, height: full.naturalHeight, ratio: full.naturalWidth / full.naturalHeight };
            setResolution(picture);
            // Upgrading the source should not restart a flight or change the current magnification.
            // The new dimensions are used when the viewport next changes size.
          }
        },
        () => {},
      );
    }

    const restore = () => {
      if (finished) return;
      finished = true;
      origin.style.visibility = "";
      if (node.open) node.close();
      root.style.overflow = saved.overflow;
      root.style.scrollbarGutter = saved.gutter;
      document.dispatchEvent(new Event("site:dialog-change"));
    };

    const finish = () => {
      if (finished) return;
      const hadFocus = node.contains(document.activeElement);
      restore();
      if (hadFocus || interactive) trigger.current?.focus({ preventScroll: true });
      if (interactive) window.scrollTo({ left: saved.x, top: saved.y, behavior: "instant" });
      onClosed();
    };

    const close = () => {
      if (closing) return;
      closing = true;
      cancelAnimationFrame(frame);
      if (reduced) {
        finish();
        return;
      }
      const current = img.getBoundingClientRect();
      const destination = visibleImageBox(origin, zoom.ratio);
      const backOpacity = getComputedStyle(back).opacity;
      const hudOpacity = getComputedStyle(hud).opacity;
      const from = { transform: invert(current, box) };
      imageMotion?.cancel();
      openingBack?.cancel();
      openingHud?.cancel();
      const to = destination.width && destination.height
        ? { transform: invert(destination, box) }
        : { ...from, opacity: 0 };
      imageMotion = img.animate([from, to], { duration: 460, easing: EASE_IN_OUT, fill: "forwards" });
      back.animate([{ opacity: backOpacity }, { opacity: 0 }], {
        duration: 400,
        easing: "ease-in",
        fill: "forwards",
      });
      hud.animate([{ opacity: hudOpacity }, { opacity: 0 }], { duration: 180, fill: "forwards" });
      imageMotion.finished.then(finish, finish);
    };

    const onCancel = (event: Event) => {
      event.preventDefault();
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const onResize = () => {
      if (closing) return;
      imageMotion?.cancel();
      ({ area, available } = measureViewer());
      fit = fitImageBox(available, picture.ratio, picture.width);
      draw();
    };
    const closeOnClick = (event: Event) => {
      if (imageGestures && dragged && (event.target === img || event.target === node)) {
        dragged = false;
        return;
      }
      if (!interactive || event.target === back || event.target === node || (imageGestures && event.target === img)) close();
    };
    const onNativeClose = () => {
      if (!finished && !node.open) finish();
    };
    const startDrag = (event: PointerEvent) => {
      if (closing || drag || event.button !== 0) return;
      dragged = false;
      if (event.target !== img || !level) return;
      try {
        img.setPointerCapture(event.pointerId);
      } catch {
        // An untracked pointer can still pan while its events land on the image.
      }
      img.dataset.dragging = "";
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, pan };
    };
    const moveDrag = (event: PointerEvent) => {
      if (closing || drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (imageGestures && !dragged && Math.hypot(dx, dy) < DRAG_THRESHOLD_PIXELS) return;
      dragged = true;
      pan = { x: drag.pan.x + dx, y: drag.pan.y + dy };
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        draw();
      });
    };
    const endDrag = (event: PointerEvent) => {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      delete img.dataset.dragging;
    };
    const adjustZoom = (direction: -1 | 1 | "fit") => {
      if (closing) return;
      const nextLevel = direction === "fit" ? 0 : clamp(level + direction, 0, LAST_ZOOM_LEVEL);
      if (level === nextLevel) return;
      const factor = ZOOM_LEVELS[nextLevel] / ZOOM_LEVELS[level];
      pan = { x: pan.x * factor, y: pan.y * factor };
      level = nextLevel;
      animateZoom();
      setZoomLevel(level);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      const mode = event.deltaMode;
      const { deltaX, deltaY, timeStamp } = event;
      if (closing || drag || Math.abs(deltaY) <= Math.abs(deltaX)) return;
      const unit = mode === WheelEvent.DOM_DELTA_LINE ? 16 : mode === WheelEvent.DOM_DELTA_PAGE ? area.height : 1;
      // Group small touchpad events into a step. A mouse-wheel notch takes effect immediately.
      if (timeStamp - lastWheelTime > 160 || Math.sign(wheelPixels) !== Math.sign(deltaY)) wheelPixels = 0;
      lastWheelTime = timeStamp;
      wheelPixels += deltaY * unit;
      if (Math.abs(wheelPixels) < WHEEL_STEP_PIXELS) return;
      adjustZoom(wheelPixels < 0 ? 1 : -1);
      wheelPixels = 0;
    };
    requestClose.current = close;
    changeZoom.current = adjustZoom;

    node.addEventListener("cancel", onCancel);
    node.addEventListener("click", closeOnClick);
    if (imageGestures) node.addEventListener("wheel", onWheel, { passive: false });
    else if (!interactive) node.addEventListener("wheel", close, { passive: true });
    if (interactive) {
      node.addEventListener("keydown", onKeyDown);
      node.addEventListener("close", onNativeClose);
      node.addEventListener("pointerdown", startDrag);
      img.addEventListener("pointermove", moveDrag);
      img.addEventListener("pointerup", endDrag);
      img.addEventListener("pointercancel", endDrag);
      img.addEventListener("lostpointercapture", endDrag);
    }
    window.addEventListener("resize", onResize);
    return () => {
      node.removeEventListener("cancel", onCancel);
      node.removeEventListener("click", closeOnClick);
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("wheel", close);
      node.removeEventListener("keydown", onKeyDown);
      node.removeEventListener("close", onNativeClose);
      node.removeEventListener("pointerdown", startDrag);
      img.removeEventListener("pointermove", moveDrag);
      img.removeEventListener("pointerup", endDrag);
      img.removeEventListener("pointercancel", endDrag);
      img.removeEventListener("lostpointercapture", endDrag);
      window.removeEventListener("resize", onResize);
      requestClose.current = null;
      changeZoom.current = null;
      cancelAnimationFrame(frame);
      imageMotion?.cancel();
      openingBack?.cancel();
      openingHud?.cancel();
      restore();
    };
  }, [interactive, imageGestures, trigger, zoom, src, onClosed]);

  const controlButton = "grid size-11 place-items-center rounded-md text-fg transition-colors hover:bg-accent-soft hover:text-accent disabled:cursor-default disabled:text-muted/45 disabled:hover:bg-transparent";

  return (
    <dialog
      ref={dialog}
      aria-label={alt || t("zoomImage")}
      data-lenis-prevent={interactive || undefined}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none cursor-zoom-out overflow-hidden border-0 bg-transparent p-0 text-fg backdrop:bg-transparent"
    >
      <div ref={scrim} className="absolute inset-0 bg-bg/95" />
      {/* The original file (already cached from the article preview first); next/image would re-request it. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={image}
        src={zoom.preview}
        alt={alt}
        draggable={false}
        className={cn(
          "absolute left-0 top-0 max-w-none origin-top-left select-none rounded-lg border border-line object-contain shadow-[0_40px_120px_-40px_var(--accent-glow)]",
          interactive && "touch-none",
          interactive && zoomLevel > 0 && "cursor-grab data-[dragging]:cursor-grabbing",
        )}
      />
      <div ref={chrome} className="pointer-events-none absolute inset-0">
        <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-4 p-3 sm:p-5">
          <p className="fx-terminal flex items-center gap-2 uppercase">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            {resolution.width} × {resolution.height}
          </p>
          <div className="pointer-events-auto flex items-center gap-2">
            {!(interactive && src.startsWith("data:")) && (
              <a
                href={src}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-bg-elevated/80 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-muted backdrop-blur transition-colors hover:border-accent hover:text-accent"
              >
                {t("openOriginal")}
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              ref={closeButton}
              type="button"
              aria-label={t("closeImage")}
              data-cursor="snap"
              onClick={() => requestClose.current?.()}
              className="grid h-11 w-11 place-items-center rounded-full border border-line bg-bg-elevated/80 text-fg backdrop-blur transition-[color,border-color,rotate] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:rotate-90 hover:border-accent hover:text-accent"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div ref={footer} className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-5 pb-4 text-center sm:pb-6">
          {controls && (
            <div data-article-zoom-controls className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-line bg-bg-elevated/95 p-0.5 shadow-soft backdrop-blur-sm">
              <button type="button" className={controlButton} aria-label={controls.zoomOut} title={controls.zoomOut}
                disabled={!zoomLevel} onClick={() => changeZoom.current?.(-1)}>
                <Minus aria-hidden className="size-4" />
              </button>
              <span className="min-w-12 font-mono text-xs tabular-nums text-fg" aria-live="polite">{ZOOM_LEVELS[zoomLevel] * 100}%</span>
              <button type="button" className={controlButton} aria-label={controls.zoomIn} title={controls.zoomIn}
                disabled={zoomLevel === LAST_ZOOM_LEVEL} onClick={() => changeZoom.current?.(1)}>
                <Plus aria-hidden className="size-4" />
              </button>
              {controls.reset && (
                <button type="button" className={controlButton} aria-label={controls.reset} title={controls.reset}
                  disabled={!zoomLevel} onClick={() => changeZoom.current?.("fit")}>
                  <Scan aria-hidden className="size-4" />
                </button>
              )}
            </div>
          )}
          {caption && <p className="max-w-3xl text-sm leading-6 text-muted">{caption}</p>}
          {!interactive && <p className="fx-terminal hidden pointer-fine:block">{t("zoomHint")}</p>}
        </div>
      </div>
    </dialog>
  );
}

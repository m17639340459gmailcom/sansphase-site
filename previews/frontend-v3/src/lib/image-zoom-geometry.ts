import { clamp } from "./utils";

type Size = { width: number; height: number };
export type ZoomImageBox = Size & { left: number; top: number };

export function fitImageBox(available: Size, ratio: number, naturalWidth: number): Size {
  const width = Math.max(1, Math.min(available.width, available.height * ratio, naturalWidth || Infinity));
  return { width, height: width / ratio };
}

/** Center each axis that fits, and let large axes pan only as far as their edges. */
export function zoomImageBox(area: Size, available: Size, fit: Size, scale: number, pan: { x: number; y: number }): ZoomImageBox {
  const width = fit.width * scale;
  const height = fit.height * scale;
  const maxX = Math.max(0, (width - available.width) / 2);
  const maxY = Math.max(0, (height - available.height) / 2);
  return {
    width, height,
    left: (area.width - width) / 2 + clamp(pan.x, -maxX, maxX),
    top: (area.height - height) / 2 + clamp(pan.y, -maxY, maxY),
  };
}

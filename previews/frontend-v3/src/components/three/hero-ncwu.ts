import { CREST_BITS, CREST_SIDE } from "./hero-ncwu-mask";
import { sampleMask } from "./hero-sampler";
import type { ShapeBuild } from "./hero-shapes";

/** Sample the supplied mark once per atlas, independently of fonts and canvas support. */
export function buildNcwuCrest(count: number): ShapeBuild {
  const bytes = atob(CREST_BITS);
  const data = new Uint8Array(CREST_SIDE * CREST_SIDE);
  for (let i = 0; i < bytes.length; i++) {
    const bits = bytes.charCodeAt(i);
    if (!bits) continue;
    for (let bit = 0; bit < 8; bit++) data[i * 8 + bit] = (bits >> (7 - bit)) & 1;
  }
  const { positions, styles } = sampleMask({ width: CREST_SIDE, height: CREST_SIDE, data }, count, {
    width: 2.63, height: 2.63, depth: 0.037, edgeWeight: 0.6, salt: 1951,
  });
  for (let i = 0; i < positions.length; i += 3) {
    // Keep the two circular borders blue and the lettering neutral in both themes.
    const radius = Math.hypot(positions[i], positions[i + 1]);
    const border = radius > 1.218 || (radius > 0.847 && radius < 0.87);
    styles[i] = border ? 1 : 0.12;
    styles[i + 1] *= border ? 0.91 : 1.2;
    styles[i + 2] *= border ? 1.14 : 1.24;
  }
  return { positions, styles };
}

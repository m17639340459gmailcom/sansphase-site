/** Idle motion applied to the resting targets (all amplitudes in model units/radians). */
export type ShapeMotion = {
  /** Uniform scale applied to the built positions. */
  scale: number;
  /** Slow yaw oscillation: angle = sin(time * speed) * amplitude. */
  sway: { amplitude: number; speed: number };
  /** Coherent simplex undulation of the resting surface. */
  ripple: { amplitude: number; frequency: number; speed: number };
  /** Stack breathing along `axis`; `spread` separates groups around `center`. */
  breathe: { amplitude: number; spread: number; speed: number; center: number; axis: readonly [number, number, number] };
};

export const STILL_MOTION: ShapeMotion = {
  scale: 1,
  sway: { amplitude: 0, speed: 0 },
  ripple: { amplitude: 0, frequency: 1, speed: 0 },
  breathe: { amplitude: 0, spread: 0, speed: 0, center: 0, axis: [0, 1, 0] },
};

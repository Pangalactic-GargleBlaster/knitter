// Brightness histogram of the stitch cells, and the rules for the color-change lines.
//
// A threshold `t` is the brightness where the next color starts: a cell with brightness
// `v` gets color k = (number of thresholds <= v). Thresholds sit between histogram values.

export interface Histogram {
  /** Lowest and highest cell brightness (whole numbers, 0-255). */
  min: number;
  max: number;
  /** counts[i] = number of cells with brightness min + i. */
  counts: number[];
}

/** Histogram of cell brightness values; negative values (cells off the photo) are skipped. */
export function buildHistogram(values: Float32Array): Histogram | null {
  let min = 255;
  let max = 0;
  const all = new Array<number>(256).fill(0);
  let any = false;
  for (const value of values) {
    if (value < 0) continue;
    const v = Math.min(255, Math.max(0, Math.round(value)));
    all[v]++;
    if (v < min) min = v;
    if (v > max) max = v;
    any = true;
  }
  if (!any) return null;
  return { min, max, counts: all.slice(min, max + 1) };
}

/** Which color (0-based) a brightness gets. */
export function colorIndex(value: number, thresholds: number[]): number {
  let k = 0;
  while (k < thresholds.length && value >= thresholds[k]) k++;
  return k;
}

/** Marks a cell that is off the photo (no color). */
export const NO_COLOR = 255;

/**
 * The pattern: each cell gets the color of the brightness range it falls in.
 * Same layout as the input (row by row, top row first); NO_COLOR for cells off the photo.
 */
export function assignColors(values: Float32Array, thresholds: number[]): Uint8Array {
  const out = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) {
    out[i] = values[i] < 0 ? NO_COLOR : colorIndex(Math.round(values[i]), thresholds);
  }
  return out;
}

/** Can `colorCount` colors each get at least one brightness value? */
export function hasRoomFor(h: Histogram, colorCount: number): boolean {
  return h.max - h.min + 1 >= colorCount;
}

/** Thresholds that split the brightness range into equal parts. */
export function evenThresholds(h: Histogram, colorCount: number): number[] {
  const n = h.max - h.min + 1;
  const t: number[] = [];
  for (let k = 1; k < colorCount; k++) t.push(h.min + Math.round((k * n) / colorCount));
  return t;
}

/**
 * Move thresholds as little as possible so that, within this histogram's range, every
 * color gets at least one brightness value and the lines stay in order.
 * Returns null if the range is too narrow for that many colors.
 */
export function fitThresholds(thresholds: number[], h: Histogram, colorCount: number): number[] | null {
  if (!hasRoomFor(h, colorCount)) return null;
  if (thresholds.length !== colorCount - 1) thresholds = evenThresholds(h, colorCount);
  const t = thresholds.map(Math.round);
  // Forward: each line at least one value after the previous (the first after the minimum).
  for (let k = 0; k < t.length; k++) t[k] = Math.max(t[k], k === 0 ? h.min + 1 : t[k - 1] + 1);
  // Backward: each line at least one value before the next (the last at most the maximum).
  for (let k = t.length - 1; k >= 0; k--) t[k] = Math.min(t[k], k === t.length - 1 ? h.max : t[k + 1] - 1);
  return t;
}

/** Where line `index` may be dragged to, given the other lines. */
export function thresholdLimits(thresholds: number[], index: number, h: Histogram): [number, number] {
  const low = index === 0 ? h.min + 1 : thresholds[index - 1] + 1;
  const high = index === thresholds.length - 1 ? h.max : thresholds[index + 1] - 1;
  return [low, high];
}

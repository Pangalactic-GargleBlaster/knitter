// "Automatico": each stitch gets the yarn color closest to its average color.

import { NO_COLOR } from './histogram';

/** "#rrggbb" -> [r, g, b], 0-255. */
export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * For each cell, the index of the palette color with the smallest sum of squared differences
 * of R, G and B (sRGB 0-255). `colors` has three numbers per cell; cells whose `brightness`
 * is negative are off the photo and get NO_COLOR. On a tie the earlier palette color wins.
 */
export function nearestColors(colors: Uint8Array, brightness: Float32Array, palette: string[]): Uint8Array {
  const yarns = palette.map(hexToRgb);
  const result = new Uint8Array(brightness.length);
  for (let i = 0; i < brightness.length; i++) {
    if (brightness[i] < 0) {
      result[i] = NO_COLOR;
      continue;
    }
    const r = colors[i * 3];
    const g = colors[i * 3 + 1];
    const b = colors[i * 3 + 2];
    let best = 0;
    let bestDistance = Infinity;
    for (let k = 0; k < yarns.length; k++) {
      const [yr, yg, yb] = yarns[k];
      const distance = (r - yr) ** 2 + (g - yg) ** 2 + (b - yb) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = k;
      }
    }
    result[i] = best;
  }
  return result;
}

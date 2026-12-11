// "Sharpness" of each stitch: how strongly brightness changes around it, measured on the
// downsampled image (the grid of cell brightness values), so it reflects edges at stitch
// scale (the outlines of the subject) rather than fine texture in the photo.

/**
 * Gradient magnitude of a grid of cell brightness values (0-255, -1 = off the photo),
 * row by row from the top. Uses a Sobel filter, scaled so that a hard black-to-white step
 * between neighboring stitches measures about 255 (values are capped at 255).
 * Off-photo cells stay -1; off-photo or out-of-grid neighbors count as equal to the
 * center cell, so the photo's edge doesn't look like an outline.
 */
export function gradientMagnitude(values: Float32Array, columns: number, rows: number): Float32Array {
  const out = new Float32Array(values.length);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const center = values[y * columns + x];
      if (center < 0) {
        out[y * columns + x] = -1;
        continue;
      }
      const at = (dx: number, dy: number) => {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) return center;
        const v = values[ny * columns + nx];
        return v < 0 ? center : v;
      };
      const gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - (at(-1, -1) + 2 * at(-1, 0) + at(-1, 1));
      const gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - (at(-1, -1) + 2 * at(0, -1) + at(1, -1));
      out[y * columns + x] = Math.min(255, Math.hypot(gx, gy) / 4);
    }
  }
  return out;
}

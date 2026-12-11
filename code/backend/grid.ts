// Grid size: how many stitches (columns) and rows the pattern has.

/** More stitches than this per side would be unknittable and too dense to draw. */
export const MAX_STITCHES = 1000;

export interface GridSize {
  columns: number;
  rows: number;
  /** Width / height of the finished piece, used to shape the grid on screen. */
  aspect: number;
}

/**
 * Parse what she typed into a number field. Accepts "12", "2.5" and "2,5".
 * Returns null for empty or invalid text.
 */
export function parseNumber(text: string): number | null {
  const cleaned = text.trim().replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** Grid from a stitch count and a row count. */
export function gridFromStitches(columns: number, rows: number): GridSize | null {
  if (!isStitchCount(columns) || !isStitchCount(rows)) return null;
  return { columns, rows, aspect: columns / rows };
}

/** Grid from the finished size in cm and the size of one (square) stitch in cm. */
export function gridFromDimensions(widthCm: number, heightCm: number, stitchCm: number): GridSize | null {
  if (!(widthCm > 0 && heightCm > 0 && stitchCm > 0)) return null;
  const columns = Math.max(1, Math.round(widthCm / stitchCm));
  const rows = Math.max(1, Math.round(heightCm / stitchCm));
  if (columns > MAX_STITCHES || rows > MAX_STITCHES) return null;
  return { columns, rows, aspect: widthCm / heightCm };
}

export function isStitchCount(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= MAX_STITCHES;
}

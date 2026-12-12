// A saved pattern, and her progress knitting it.

export interface SavedPattern {
  id: string;
  name: string;
  createdAt: number;
  /** Last time it was saved or her progress changed; the list shows the most recent first. */
  updatedAt: number;
  columns: number;
  rows: number;
  /** Width / height of the finished piece (cells can be slightly non-square in Dimensions mode). */
  aspect: number;
  /** Yarn colors as hex, in the order she arranged them. */
  colors: string[];
  /**
   * One index into `colors` per stitch, row by row, top row first (the way it's drawn).
   * When knitting, row 1 is the bottom row.
   */
  cells: Uint8Array;
  /** The row she's on, counted from the bottom (1 = first row). */
  currentRow: number;
}

export function newPatternId(): string {
  return crypto.randomUUID();
}

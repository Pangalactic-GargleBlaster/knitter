// Pattern data model: the types the rest of the app passes around.

/** Knitting gauge as printed on yarn labels: counts over a 4" (10 cm) square. */
export interface Gauge {
  stitchesPer4in: number;
  rowsPer4in: number;
}

/** One yarn she owns or plans to use. */
export interface Yarn {
  id: string;
  name: string;
  /** sRGB hex, e.g. "#c0392b". */
  color: string;
  /** Optional, for skein estimates. */
  yardsPerSkein?: number;
}

/** A finished chart: a grid of palette indices, row 0 = bottom row (row 1 when knitting). */
export interface Pattern {
  id: string;
  name: string;
  createdAt: number;
  width: number; // stitches
  height: number; // rows
  gauge: Gauge;
  palette: Yarn[];
  /** width * height entries, row-major from the bottom row; each is an index into palette. */
  cells: Uint8Array;
}

/** Her knitting progress on one pattern. */
export interface Progress {
  patternId: string;
  /** Rows completed, counted from the bottom. */
  rowsDone: number;
  updatedAt: number;
}

/** Aspect ratio of one stitch (height / width) for a gauge. Square grids use 1. */
export function stitchAspect(g: Gauge): number {
  return g.stitchesPer4in / g.rowsPer4in;
}

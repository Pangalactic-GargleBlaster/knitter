// Draws a saved pattern: rows up to the current one in their colors, the rows above it in
// gray at half opacity. Used for the big chart in the pattern view and the list thumbnails.
//
// Like the New pattern view, cells and grid lines are drawn at exact (fractional) positions,
// all cells of one color as one shape, and the browser anti-aliases the edges.

import type { SavedPattern } from '../backend/pattern';

/** Opacity of the rows she hasn't reached yet. */
const UPCOMING_ALPHA = 0.5;
/** Painted under the cells, so the gray rows look the same everywhere. */
const BACKGROUND = '#fbf7f2';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Runs of same-colored stitches within a row (one rectangle each instead of one per stitch).
 * Built once per pattern; only which runs are gray changes when the current row moves.
 */
interface Runs {
  count: number;
  row: Uint16Array; // top row = 0
  x: Uint16Array;
  length: Uint16Array;
  color: Uint8Array;
}

function buildRuns({ columns, rows, cells }: SavedPattern): Runs {
  const row = new Uint16Array(cells.length);
  const x = new Uint16Array(cells.length);
  const length = new Uint16Array(cells.length);
  const color = new Uint8Array(cells.length);
  let count = 0;
  for (let y = 0; y < rows; y++) {
    let start = 0;
    while (start < columns) {
      const c = cells[y * columns + start];
      let end = start + 1;
      while (end < columns && cells[y * columns + end] === c) end++;
      row[count] = y;
      x[count] = start;
      length[count] = end - start;
      color[count] = c;
      count++;
      start = end;
    }
  }
  return { count, row, x, length, color };
}

/** The largest rectangle with the piece's proportions that fits in the box, centered. */
function fit(boxW: number, boxH: number, aspect: number): Rect {
  let w = boxW;
  let h = w / aspect;
  if (h > boxH) {
    h = boxH;
    w = h * aspect;
  }
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

/** A color's brightness as a gray, so upcoming rows keep their light/dark contrast. */
function grayOf(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const level = Math.round(0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255));
  return `rgb(${level} ${level} ${level})`;
}

/**
 * Draw the pattern into `rect` (canvas pixels). Rows numbered (from the bottom) above
 * `currentRow` are gray. `lineWidth` 0 draws no grid lines.
 */
function drawPattern(
  ctx: CanvasRenderingContext2D,
  pattern: SavedPattern,
  runs: Runs,
  rect: Rect,
  currentRow: number,
  lineWidth: number,
) {
  const { columns, rows, colors } = pattern;
  const cellW = rect.w / columns;
  const cellH = rect.h / rows;
  // Row numbers 1..currentRow are the bottom `currentRow` rows, i.e. top-based rows from here on.
  const firstReached = rows - currentRow;

  const reached = colors.map(() => new Path2D());
  const upcoming = colors.map(() => new Path2D());
  for (let i = 0; i < runs.count; i++) {
    const paths = runs.row[i] >= firstReached ? reached : upcoming;
    paths[runs.color[i]]?.rect(runs.x[i], runs.row[i], runs.length[i], 1); // NO_COLOR: left empty
  }

  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  ctx.save();
  ctx.setTransform(cellW, 0, 0, cellH, rect.x, rect.y); // 1 unit = 1 stitch
  colors.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fill(reached[i]);
  });
  ctx.globalAlpha = UPCOMING_ALPHA;
  colors.forEach((color, i) => {
    ctx.fillStyle = grayOf(color);
    ctx.fill(upcoming[i]);
  });
  ctx.restore();

  if (lineWidth > 0) {
    ctx.strokeStyle = 'white';
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let i = 1; i < columns; i++) {
      const x = rect.x + i * cellW;
      ctx.moveTo(x, rect.y);
      ctx.lineTo(x, rect.y + rect.h);
    }
    for (let j = 1; j < rows; j++) {
      const y = rect.y + j * cellH;
      ctx.moveTo(rect.x, y);
      ctx.lineTo(rect.x + rect.w, y);
    }
    ctx.stroke();
  }
}

/** The big chart in the pattern view: fills its square edge to edge (no margin). */
export class PatternChart {
  private readonly ctx: CanvasRenderingContext2D;
  private pattern: SavedPattern | null = null;
  private runs: Runs | null = null;
  private currentRow = 1;
  private drawPending = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  setPattern(pattern: SavedPattern) {
    this.pattern = pattern;
    this.runs = buildRuns(pattern);
    this.currentRow = pattern.currentRow;
    this.requestDraw();
  }

  setRow(row: number) {
    this.currentRow = row;
    this.requestDraw();
  }

  private resize() {
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round(this.canvas.clientWidth * dpr);
    const height = Math.round(this.canvas.clientHeight * dpr);
    if (width === this.canvas.width && height === this.canvas.height) return;
    this.canvas.width = width;
    this.canvas.height = height;
    this.draw(); // right away: resizing clears the canvas
  }

  private requestDraw() {
    if (this.drawPending) return;
    this.drawPending = true;
    requestAnimationFrame(() => {
      this.drawPending = false;
      this.draw();
    });
  }

  private draw() {
    const { ctx, canvas, pattern, runs } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!pattern || !runs || canvas.width === 0) return;
    const dpr = canvas.width / (canvas.clientWidth || 1);
    drawPattern(ctx, pattern, runs, fit(canvas.width, canvas.height, pattern.aspect), this.currentRow, dpr);
  }
}

/** A small picture of the pattern (with her progress) for the list, `size` CSS pixels on its long side. */
export function patternThumbnail(pattern: SavedPattern, size: number): HTMLCanvasElement {
  const dpr = window.devicePixelRatio || 1;
  const rect = fit(size, size, pattern.aspect);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(rect.w * dpr);
  canvas.height = Math.round(rect.h * dpr);
  canvas.style.width = `${rect.w}px`;
  canvas.style.height = `${rect.h}px`;
  const ctx = canvas.getContext('2d')!;
  drawPattern(ctx, pattern, buildRuns(pattern), { x: 0, y: 0, w: canvas.width, h: canvas.height }, pattern.currentRow, 0);
  return canvas;
}

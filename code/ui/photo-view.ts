// The square photo area: draws the photo and the white stitch grid on a canvas,
// and lets her zoom (pinch / mouse wheel) and pan (drag) the photo under the grid.
//
// Coordinates: "screen" = CSS pixels inside the square, "image" = pixels of the photo.

import type { GridSize } from '../backend/grid';
import type { ImageRegion } from '../backend/image-processor';

const MIN_ZOOM = 1;
const MAX_ZOOM = 10;
/** The grid sits inside the square with this margin on each side (fraction of the square's width, i.e. the window's width). */
const GRID_MARGIN = 0.05;

export type ViewMode = 'image' | 'pattern';

/** A pattern to draw: a palette index per cell (row by row, top first), as from assignColors. */
export interface Pattern {
  columns: number;
  rows: number;
  cells: Uint8Array;
  /** Hex colors; a cell index with no color here (NO_COLOR) is left empty. */
  colors: string[];
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Point {
  x: number;
  y: number;
}

export class PhotoView {
  /** Called (at most once per frame) after the photo, grid, zoom or pan changes. */
  onViewChange?: () => void;

  private readonly ctx: CanvasRenderingContext2D;
  private image: HTMLImageElement | null = null;
  private grid: GridSize | null = null;

  /** Side of the square in CSS pixels. */
  private size = 0;
  /** 1 = the whole photo fits in the square. */
  private zoom = 1;
  /** The image point shown at the center of the square. */
  private center: Point = { x: 0, y: 0 };

  /** Fingers or mouse buttons currently down, in screen coordinates. */
  private readonly pointers = new Map<number, Point>();
  private drawPending = false;
  private viewChangePending = false;

  private mode: ViewMode = 'image';
  private pattern: Pattern | null = null;
  /** The pattern at one pixel per stitch; stretched over the grid when drawn. */
  private readonly patternCanvas = document.createElement('canvas');

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;

    new ResizeObserver(() => this.resize()).observe(canvas);

    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // Older iOS Safari: stop the page itself from zooming when pinching the photo.
    canvas.addEventListener('gesturestart', (e) => e.preventDefault());
  }

  setImage(image: HTMLImageElement) {
    this.image = image;
    this.zoom = 1;
    this.center = { x: image.naturalWidth / 2, y: image.naturalHeight / 2 };
    this.clampView();
    this.requestDraw();
  }

  setGrid(grid: GridSize | null) {
    this.grid = grid;
    this.clampView();
    this.requestDraw();
  }

  /** Show the photo with the grid ('image'), or the pattern inside the grid ('pattern'). */
  setMode(mode: ViewMode) {
    this.mode = mode;
    this.requestDraw(false);
  }

  /** New pattern colors for the current grid, or null to show none. */
  setPattern(pattern: Pattern | null) {
    this.pattern = pattern;
    if (pattern) {
      const { columns, rows, cells, colors } = pattern;
      const rgb = colors.map(hexToRgb);
      this.patternCanvas.width = columns;
      this.patternCanvas.height = rows;
      const ctx = this.patternCanvas.getContext('2d')!;
      const pixels = ctx.createImageData(columns, rows);
      for (let i = 0; i < cells.length; i++) {
        const color = rgb[cells[i]];
        if (!color) continue; // off the photo: leave transparent
        pixels.data.set(color, i * 4);
        pixels.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(pixels, 0, 0);
    }
    this.requestDraw(false);
  }

  /** The part of the photo under the grid (in photo pixels) and the grid size, or null if either is missing. */
  gridSelection(): { region: ImageRegion; grid: GridSize } | null {
    if (!this.image || !this.grid || this.size === 0) return null;
    const f = this.frame();
    const topLeft = this.toImage({ x: f.x, y: f.y });
    const s = this.scale;
    return { region: { x: topLeft.x, y: topLeft.y, w: f.w / s, h: f.h / s }, grid: this.grid };
  }

  // ---------- Geometry ----------

  /** Screen pixels per image pixel. */
  private get scale(): number {
    if (!this.image) return 1;
    const fit = this.size / Math.max(this.image.naturalWidth, this.image.naturalHeight);
    return fit * this.zoom;
  }

  /** Where the photo's top-left corner is on screen. */
  private get offset(): Point {
    const s = this.scale;
    return { x: this.size / 2 - this.center.x * s, y: this.size / 2 - this.center.y * s };
  }

  /**
   * The grid's rectangle on screen: as large as possible inside the square minus the
   * margin, with the finished piece's proportions. Without a grid, the whole inner area.
   */
  private frame(): Rect {
    const margin = this.size * GRID_MARGIN;
    const box = this.size - 2 * margin;
    let w = box;
    let h = box;
    if (this.grid) {
      if (this.grid.aspect >= 1) h = box / this.grid.aspect;
      else w = box * this.grid.aspect;
    }
    return { x: (this.size - w) / 2, y: (this.size - h) / 2, w, h };
  }

  private toImage(p: Point): Point {
    const s = this.scale;
    return {
      x: this.center.x + (p.x - this.size / 2) / s,
      y: this.center.y + (p.y - this.size / 2) / s,
    };
  }

  // ---------- Zoom and pan ----------

  /** Zoom by `factor`, keeping the image point under screen point `p` where it is. */
  private zoomAt(p: Point, factor: number) {
    if (!this.image) return;
    const anchor = this.toImage(p);
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    const s = this.scale;
    this.center = {
      x: anchor.x - (p.x - this.size / 2) / s,
      y: anchor.y - (p.y - this.size / 2) / s,
    };
  }

  private panBy(dx: number, dy: number) {
    const s = this.scale;
    this.center = { x: this.center.x - dx / s, y: this.center.y - dy / s };
  }

  /**
   * Keep the grid on the photo: the photo can't be dragged so that its edge moves
   * inside the grid. If the photo is smaller than the grid in one direction, it is
   * centered on the grid in that direction.
   */
  private clampView() {
    if (!this.image || this.size === 0) return;
    const s = this.scale;
    const f = this.frame();
    const off = this.offset;
    const x = clampAxis(off.x, this.image.naturalWidth * s, f.x, f.w);
    const y = clampAxis(off.y, this.image.naturalHeight * s, f.y, f.h);
    this.center = { x: (this.size / 2 - x) / s, y: (this.size / 2 - y) / s };
  }

  // ---------- Input ----------

  private localPoint(e: PointerEvent | WheelEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onPointerDown(e: PointerEvent) {
    if (!this.image) return;
    this.pointers.set(e.pointerId, this.localPoint(e));
    try {
      // Keep receiving moves even if the finger/mouse leaves the square.
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Not fatal: the pointer just won't be captured.
    }
    this.canvas.classList.add('dragging');
  }

  private onPointerMove(e: PointerEvent) {
    const previous = this.pointers.get(e.pointerId);
    if (!previous) return;
    const before = [...this.pointers.values()];
    this.pointers.set(e.pointerId, this.localPoint(e));
    const after = [...this.pointers.values()];

    if (after.length === 1) {
      // One finger or the mouse: pan.
      this.panBy(after[0].x - before[0].x, after[0].y - before[0].y);
    } else {
      // Two fingers: zoom around the point between them, and pan as they move together.
      const [a0, b0] = before;
      const [a1, b1] = after;
      const mid0 = midpoint(a0, b0);
      const mid1 = midpoint(a1, b1);
      const d0 = distance(a0, b0);
      const d1 = distance(a1, b1);
      if (d0 > 0) this.zoomAt(mid0, d1 / d0);
      this.panBy(mid1.x - mid0.x, mid1.y - mid0.y);
    }
    this.clampView();
    this.requestDraw();
  }

  private onPointerUp(e: PointerEvent) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) this.canvas.classList.remove('dragging');
  }

  private onWheel(e: WheelEvent) {
    if (!this.image) return;
    e.preventDefault();
    // Lines -> pixels for mice that scroll by lines. Trackpad pinch arrives as wheel + ctrlKey
    // with small deltas, so it gets a stronger factor.
    const delta = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
    const speed = e.ctrlKey ? 0.01 : 0.002;
    this.zoomAt(this.localPoint(e), Math.exp(-delta * speed));
    this.clampView();
    this.requestDraw();
  }

  // ---------- Drawing ----------

  private resize() {
    const size = this.canvas.clientWidth;
    if (size === 0) return; // hidden
    this.size = size;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(size * dpr);
    this.canvas.height = Math.round(size * dpr);
    this.clampView();
    this.draw();
    this.onViewChange?.();
  }

  /**
   * Redraw on the next frame. `viewChanged` = the photo, grid, zoom or pan moved, so the
   * pattern must be measured again; redraws for new pattern data or mode pass false
   * (otherwise each new pattern would trigger another measurement, forever).
   */
  private requestDraw(viewChanged = true) {
    this.viewChangePending ||= viewChanged;
    if (this.drawPending) return;
    this.drawPending = true;
    requestAnimationFrame(() => {
      this.drawPending = false;
      this.draw();
      if (this.viewChangePending) {
        this.viewChangePending = false;
        this.onViewChange?.();
      }
    });
  }

  private draw() {
    const { ctx, canvas } = this;
    const dpr = canvas.width / (this.size || 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.image) return;

    // Photo
    const s = this.scale;
    const off = this.offset;
    ctx.setTransform(s * dpr, 0, 0, s * dpr, off.x * dpr, off.y * dpr);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.image, 0, 0);

    if (!this.grid) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const f = this.frame();
    const left = f.x * dpr;
    const top = f.y * dpr;
    const width = f.w * dpr;
    const height = f.h * dpr;

    // Pattern mode: the pattern covers the photo inside the grid; the margin still shows the photo.
    // (Only if the pattern was measured for this grid size; otherwise wait for the next one.)
    const p = this.pattern;
    if (this.mode === 'pattern' && p && p.columns === this.grid.columns && p.rows === this.grid.rows) {
      ctx.imageSmoothingEnabled = false; // hard-edged cells, not a blur
      ctx.drawImage(this.patternCanvas, left, top, width, height);
      ctx.imageSmoothingEnabled = true;
    }

    // Grid, drawn in device pixels so lines stay crisp.
    const line = Math.max(1, Math.round(dpr));
    const crisp = (v: number) => Math.round(v) + (line % 2 ? 0.5 : 0);

    ctx.strokeStyle = 'white';
    ctx.lineWidth = line;
    ctx.beginPath();
    for (let i = 1; i < this.grid.columns; i++) {
      const x = crisp(left + (i * width) / this.grid.columns);
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + height);
    }
    for (let j = 1; j < this.grid.rows; j++) {
      const y = crisp(top + (j * height) / this.grid.rows);
      ctx.moveTo(left, y);
      ctx.lineTo(left + width, y);
    }
    ctx.stroke();

    // Slightly heavier outline around the whole grid.
    ctx.lineWidth = line * 2;
    ctx.strokeRect(Math.round(left), Math.round(top), Math.round(width), Math.round(height));
  }
}

/** Clamp one axis: `pos` is the photo's leading edge, `length` its size on screen. */
function clampAxis(pos: number, length: number, frameStart: number, frameLength: number): number {
  if (length < frameLength) return frameStart + (frameLength - length) / 2;
  return Math.min(frameStart, Math.max(frameStart + frameLength - length, pos));
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

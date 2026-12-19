// Histogram of a per-stitch value (brightness or sharpness, 0-255), with draggable lines
// where one color changes to the next. Bars are drawn in the color their range will be knitted in.

import {
  buildHistogram,
  colorIndex,
  evenThresholds,
  fitThresholds,
  thresholdLimits,
  type Histogram,
} from '../backend/histogram';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HEIGHT = 140;
/** Space above the plot for the teardrop handles. */
const HANDLE_SPACE = 28;
/** Space below the plot's baseline. */
const BOTTOM_SPACE = 8;
/** Left/right padding so handles at the ends aren't cut off. */
const PAD_X = 12;

const DEFAULT_MESSAGE = 'Scegli una foto e le dimensioni della griglia per vedere qui le maglie.';

export class HistogramView {
  /** Called whenever the lines move (by dragging, or because colors or the photo changed). */
  onThresholdsChange?: (thresholds: number[] | null) => void;

  private readonly svg: SVGSVGElement;
  private readonly message: HTMLParagraphElement;
  private width = 0;
  private colors: string[] = [];
  private histogram: Histogram | null = null;
  private customMessage: string | null = null;
  /** Chart not needed (Automatico): show only problems like "no WebGPU". */
  private chartHidden = false;
  /**
   * Where she put the lines. If the visible range gets narrower (zooming, panning) the lines
   * are drawn squeezed into it, but her choice is kept for when the range widens again.
   * null = not touched yet: lines are spread evenly over the range.
   */
  private chosen: number[] | null = null;
  private drag: { index: number; pointerId: number } | null = null;

  constructor(private readonly container: HTMLElement) {
    container.classList.add('histogram');
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('height', String(HEIGHT));
    this.svg.setAttribute('aria-label', 'Istogramma delle maglie');
    this.message = document.createElement('p');
    this.message.className = 'histogram-message';
    container.append(this.svg, this.message);

    new ResizeObserver(() => {
      this.width = this.svg.clientWidth;
      this.render();
    }).observe(this.svg);

    this.svg.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.svg.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.svg.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.svg.addEventListener('pointercancel', (e) => this.onPointerUp(e));
  }

  setColors(colors: string[]) {
    if (colors.length !== this.colors.length) this.chosen = null; // a color was added or removed
    this.colors = [...colors];
    this.render();
    this.notify();
  }

  /** Cell brightness values from the GPU, or null if there's nothing to show. */
  setValues(values: Float32Array | null) {
    this.customMessage = null;
    this.histogram = values ? buildHistogram(values) : null;
    this.render();
    this.notify();
  }

  /** Hide the chart and its lines; messages about problems (no WebGPU, errors) still show. */
  setChartHidden(hidden: boolean) {
    this.chartHidden = hidden;
    this.container.classList.toggle('chart-hidden', hidden);
    this.render();
  }

  /** Forget where she put the lines (spread them evenly again), e.g. when the values mean something else. */
  resetThresholds() {
    this.chosen = null;
  }

  /** Show a message instead of a histogram. */
  setMessage(text: string) {
    this.customMessage = text;
    this.histogram = null;
    this.render();
    this.notify();
  }

  /** The lines as currently shown, or null if there's no histogram. */
  thresholds(): number[] | null {
    const h = this.histogram;
    if (!h) return null;
    return fitThresholds(this.chosen ?? evenThresholds(h, this.colors.length), h, this.colors.length);
  }

  private notify() {
    this.onThresholdsChange?.(this.thresholds());
  }

  // ---------- Geometry ----------

  private get plotTop() {
    return HANDLE_SPACE;
  }

  private get plotBottom() {
    return HEIGHT - BOTTOM_SPACE;
  }

  /** Width of one histogram value on screen. */
  private binWidth(h: Histogram) {
    return (this.width - 2 * PAD_X) / (h.max - h.min + 1);
  }

  /** Screen x of the line where brightness `t` starts. */
  private xOf(t: number, h: Histogram) {
    return PAD_X + (t - h.min) * this.binWidth(h);
  }

  /** The between-values position nearest to screen x. */
  private thresholdAt(x: number, h: Histogram) {
    return h.min + Math.round((x - PAD_X) / this.binWidth(h));
  }

  // ---------- Dragging the lines ----------

  private localX(e: PointerEvent) {
    return e.clientX - this.svg.getBoundingClientRect().left;
  }

  private onPointerDown(e: PointerEvent) {
    const handle = (e.target as Element).closest<SVGGElement>('[data-index]');
    if (!handle || !this.histogram) return;
    e.preventDefault();
    this.drag = { index: Number(handle.dataset.index), pointerId: e.pointerId };
    try {
      this.svg.setPointerCapture(e.pointerId); // keep the drag even if the finger leaves the box
    } catch {
      // Not fatal.
    }
    this.svg.classList.add('dragging');
  }

  private onPointerMove(e: PointerEvent) {
    const h = this.histogram;
    const current = this.thresholds();
    if (!this.drag || e.pointerId !== this.drag.pointerId || !h || !current) return;
    const [low, high] = thresholdLimits(current, this.drag.index, h);
    const t = Math.min(high, Math.max(low, this.thresholdAt(this.localX(e), h)));
    if (t === current[this.drag.index]) return;
    current[this.drag.index] = t;
    this.chosen = current;
    this.render();
    this.notify();
  }

  private onPointerUp(e: PointerEvent) {
    if (this.drag?.pointerId !== e.pointerId) return;
    this.drag = null;
    this.svg.classList.remove('dragging');
  }

  // ---------- Drawing ----------

  private render() {
    const h = this.histogram;
    const width = this.width;
    this.svg.setAttribute('viewBox', `0 0 ${width} ${HEIGHT}`);
    this.svg.replaceChildren();

    if (this.chartHidden) {
      this.message.textContent = this.customMessage ?? '';
      return;
    }
    if (!h || width === 0 || this.colors.length === 0) {
      this.message.textContent = this.customMessage ?? DEFAULT_MESSAGE;
      return;
    }

    const thresholds = this.thresholds();
    this.message.textContent = thresholds
      ? ''
      : `Questa parte della foto non ha abbastanza livelli diversi per ${this.colors.length} colori.`;

    // Bars
    const bars = el('g', { class: 'bars' });
    const bw = this.binWidth(h);
    const gap = bw > 4 ? 1 : 0;
    const tallest = Math.max(...h.counts);
    const plotHeight = this.plotBottom - this.plotTop;
    h.counts.forEach((count, i) => {
      if (count === 0) return;
      const barHeight = Math.max(1.5, (count / tallest) * plotHeight);
      const color = thresholds ? this.colors[colorIndex(h.min + i, thresholds)] : '#9a8f88';
      bars.append(
        el('rect', {
          x: PAD_X + i * bw + gap / 2,
          y: this.plotBottom - barHeight,
          width: Math.max(0.5, bw - gap),
          height: barHeight,
          fill: color,
        }),
      );
    });
    this.svg.append(bars);

    this.svg.append(
      el('line', { class: 'baseline', x1: PAD_X, x2: width - PAD_X, y1: this.plotBottom, y2: this.plotBottom }),
    );

    // Lines with teardrop handles
    thresholds?.forEach((t, index) => {
      const x = this.xOf(t, h);
      const handle = el('g', { class: 'threshold', 'data-index': index });
      handle.append(
        el('line', { x1: x, x2: x, y1: 20, y2: this.plotBottom }),
        el('path', { class: 'teardrop', d: teardrop(x) }),
        // Wide invisible strip so the line is easy to grab with a finger.
        el('rect', { class: 'hit', x: x - 16, y: 0, width: 32, height: this.plotBottom }),
      );
      this.svg.append(handle);
    });
  }
}

/** A drop shape hanging point-down onto the line at x. */
function teardrop(x: number): string {
  const r = 8;
  const cy = 10;
  const tip = 24;
  return (
    `M ${x} ${tip} ` +
    `C ${x - 3} ${tip - 5} ${x - r} ${cy + 5} ${x - r} ${cy} ` +
    `A ${r} ${r} 0 1 1 ${x + r} ${cy} ` +
    `C ${x + r} ${cy + 5} ${x + 3} ${tip - 5} ${x} ${tip} Z`
  );
}

function el(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

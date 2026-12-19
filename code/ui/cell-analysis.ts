// Keeps the measurements in sync with the photo and grid: whenever the grid, zoom or pan
// changes, measure every stitch cell's brightness and color on the GPU and report them (onMeasured).
// The histogram is only used here for messages (no WebGPU, errors).
// At most one GPU measurement runs at a time; changes that arrive meanwhile are
// coalesced into a single follow-up, so dragging stays smooth.

import { getGpuDevice } from '../backend/gpu/device';
import { ImageProcessor } from '../backend/image-processor';
import type { HistogramView } from './histogram-view';
import type { PhotoView } from './photo-view';

/** Every cell's measurements, row by row from the top. */
export interface MeasuredCells {
  /** Brightness 0-255 (or something derived from it, like sharpness); -1 = off the photo. */
  values: Float32Array;
  /** Average color, sRGB 0-255, three numbers (R, G, B) per cell. */
  colors: Uint8Array;
  columns: number;
  rows: number;
}

export class CellAnalysis {
  /** Called with each new measurement (null when there's nothing to measure). */
  onMeasured?: (cells: MeasuredCells | null) => void;

  private processor: ImageProcessor | null = null;
  /** Processors replaced while a measurement was running; destroyed once it finishes. */
  private retired: ImageProcessor[] = [];
  private loadToken = 0;
  private running = false;
  private stale = false;
  /** No WebGPU here: keep showing that message. */
  private unsupported = false;

  constructor(
    private readonly view: PhotoView,
    private readonly histogram: HistogramView,
  ) {}

  /** A new photo: build its grayscale pyramid on the GPU, then measure. */
  async setImage(image: HTMLImageElement) {
    const token = ++this.loadToken;
    const device = await getGpuDevice();
    if (!device) {
      this.unsupported = true;
      this.onMeasured?.(null);
      this.histogram.setMessage('Questo dispositivo non supporta WebGPU, che serve a Knitter per leggere la foto.');
      return;
    }
    const processor = await ImageProcessor.create(device, image);
    if (token !== this.loadToken) {
      processor.destroy(); // an even newer photo was picked meanwhile
      return;
    }
    if (this.processor) this.retired.push(this.processor);
    this.processor = processor;
    this.cleanUp();
    this.refresh();
  }

  /** Measure again (call whenever the grid, zoom or pan changes). */
  async refresh() {
    if (this.running) {
      this.stale = true;
      return;
    }
    this.running = true;
    try {
      do {
        this.stale = false;
        const selection = this.view.gridSelection();
        const processor = this.processor;
        if (!processor || !selection) {
          if (!this.unsupported) this.publish(null);
          continue;
        }
        const { region, grid } = selection;
        const { brightness, colors } = await processor.sampleCells(region, grid.columns, grid.rows);
        // Show it even if the view has moved since (it's at most a frame old): while she's
        // dragging, every result is overtaken by a newer request, and waiting would mean
        // nothing updates until she lets go.
        this.publish({ values: brightness, colors, columns: grid.columns, rows: grid.rows });
      } while (this.stale);
    } catch (error) {
      console.error(error);
      this.onMeasured?.(null);
      this.histogram.setMessage('Qualcosa è andato storto durante la lettura della foto.');
    } finally {
      this.running = false;
      this.cleanUp();
    }
  }

  private publish(cells: MeasuredCells | null) {
    this.onMeasured?.(cells);
  }

  private cleanUp() {
    if (this.running) return;
    for (const p of this.retired) p.destroy();
    this.retired = [];
  }
}

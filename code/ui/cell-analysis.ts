// Keeps the histogram in sync with the photo and grid: whenever the grid, zoom or pan
// changes, measure every stitch cell on the GPU and update the histogram.
// At most one GPU measurement runs at a time; changes that arrive meanwhile are
// coalesced into a single follow-up, so dragging stays smooth.

import { getGpuDevice } from '../backend/gpu/device';
import { ImageProcessor } from '../backend/image-processor';
import type { HistogramView } from './histogram-view';
import type { PhotoView } from './photo-view';

export class CellAnalysis {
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
      this.histogram.setMessage("This device doesn't support WebGPU, which Knitter needs to read the photo.");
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
          if (!this.unsupported) this.histogram.setValues(null);
          continue;
        }
        const { region, grid } = selection;
        const values = await processor.sampleCells(region, grid.columns, grid.rows);
        if (!this.stale) this.histogram.setValues(values);
      } while (this.stale);
    } catch (error) {
      console.error(error);
      this.histogram.setMessage('Something went wrong while reading the photo.');
    } finally {
      this.running = false;
      this.cleanUp();
    }
  }

  private cleanUp() {
    if (this.running) return;
    for (const p of this.retired) p.destroy();
    this.retired = [];
  }
}

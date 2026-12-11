// "New pattern" tab: the photo area on top and the parameters below.

import { gridFromDimensions, gridFromStitches, isStitchCount, MAX_STITCHES, parseNumber } from '../backend/grid';
import type { GridSize } from '../backend/grid';
import { CellAnalysis } from './cell-analysis';
import { ColorList } from './color-list';
import { HistogramView } from './histogram-view';
import { PhotoView } from './photo-view';

export function setUpCreateTab() {
  const canvas = document.querySelector<HTMLCanvasElement>('#photo-canvas')!;
  const view = new PhotoView(canvas);

  const colors = new ColorList(document.querySelector<HTMLUListElement>('#color-list')!);
  const histogram = new HistogramView(document.querySelector<HTMLDivElement>('#histogram')!);
  histogram.setColors(colors.colors());
  colors.onChange = () => histogram.setColors(colors.colors());

  const analysis = new CellAnalysis(view, histogram);
  view.onViewChange = () => analysis.refresh();

  setUpPhoto(canvas, view, analysis);
  setUpGridSize(view);
}

// --- Photo ---

function setUpPhoto(canvas: HTMLCanvasElement, view: PhotoView, analysis: CellAnalysis) {
  const input = document.querySelector<HTMLInputElement>('#photo-input')!;
  const chooseButton = document.querySelector<HTMLButtonElement>('#choose-photo')!;
  const changeButton = document.querySelector<HTMLButtonElement>('#change-photo')!;
  let currentUrl: string | null = null;

  chooseButton.addEventListener('click', () => input.click());
  changeButton.addEventListener('click', () => input.click());

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    // Let her pick the same file again later and still get a change event.
    input.value = '';
    if (!file) return;

    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      URL.revokeObjectURL(url);
      alert("Sorry, that photo couldn't be opened. Try a JPEG or PNG.");
      return;
    }

    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = url;
    canvas.hidden = false;
    chooseButton.hidden = true;
    changeButton.hidden = false;
    view.setImage(image);
    analysis.setImage(image);
  });
}

// --- Grid size ---

function setUpGridSize(view: PhotoView) {
  const modeInputs = document.querySelectorAll<HTMLInputElement>('input[name="grid-mode"]');
  const stitchFields = document.querySelector<HTMLDivElement>('#fields-stitches')!;
  const dimensionFields = document.querySelector<HTMLDivElement>('#fields-dimensions')!;
  const summary = document.querySelector<HTMLParagraphElement>('#grid-summary')!;
  const field = (id: string) => document.querySelector<HTMLInputElement>(id)!;

  const stitchesWidth = field('#stitches-width');
  const stitchesHeight = field('#stitches-height');
  const dimensionsWidth = field('#dimensions-width');
  const dimensionsHeight = field('#dimensions-height');
  const dimensionsStitch = field('#dimensions-stitch');

  const mode = () => document.querySelector<HTMLInputElement>('input[name="grid-mode"]:checked')!.value;

  /** Read a field, mark it red if it has text that isn't a valid value. */
  function read(input: HTMLInputElement, isValid: (n: number) => boolean): number | null {
    const value = parseNumber(input.value);
    const ok = value !== null && isValid(value);
    input.setAttribute('aria-invalid', String(input.value.trim() !== '' && !ok));
    return ok ? value : null;
  }

  function update() {
    const byStitches = mode() === 'stitches';
    stitchFields.hidden = !byStitches;
    dimensionFields.hidden = byStitches;

    let grid: GridSize | null = null;
    summary.textContent = '';

    if (byStitches) {
      const w = read(stitchesWidth, isStitchCount);
      const h = read(stitchesHeight, isStitchCount);
      if (w !== null && h !== null) grid = gridFromStitches(w, h);
    } else {
      const positive = (n: number) => n > 0;
      const w = read(dimensionsWidth, positive);
      const h = read(dimensionsHeight, positive);
      const s = read(dimensionsStitch, positive);
      if (w !== null && h !== null && s !== null) {
        grid = gridFromDimensions(w, h, s);
        summary.textContent = grid
          ? `${grid.columns} stitches × ${grid.rows} rows`
          : `That's more than ${MAX_STITCHES} stitches across or rows tall. Try a bigger stitch size.`;
      }
    }

    view.setGrid(grid);
  }

  for (const input of modeInputs) input.addEventListener('change', update);
  for (const input of [stitchesWidth, stitchesHeight, dimensionsWidth, dimensionsHeight, dimensionsStitch]) {
    input.addEventListener('input', update);
  }
  update();
}

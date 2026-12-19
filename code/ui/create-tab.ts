// "New pattern" tab: the photo area on top and the parameters below.

import { gridFromDimensions, gridFromStitches, isStitchCount, MAX_STITCHES, parseNumber } from '../backend/grid';
import type { GridSize } from '../backend/grid';
import { assignColors } from '../backend/histogram';
import { nearestColors } from '../backend/nearest-color';
import { newPatternId, type SavedPattern } from '../backend/pattern';
import { gradientMagnitude } from '../backend/sharpness';
import { putPattern } from '../backend/storage';
import { CellAnalysis, type MeasuredCells } from './cell-analysis';
import { ColorList } from './color-list';
import { HistogramView } from './histogram-view';
import { PhotoView, type ViewMode } from './photo-view';

type Measure = 'auto' | 'brightness' | 'sharpness';

/** `onSaved` is called with the new pattern's id once it's stored. */
export function setUpCreateTab(onSaved: (id: string) => void) {
  const canvas = document.querySelector<HTMLCanvasElement>('#photo-canvas')!;
  const view = new PhotoView(canvas);

  const colors = new ColorList(document.querySelector<HTMLUListElement>('#color-list')!);
  const histogram = new HistogramView(document.querySelector<HTMLDivElement>('#histogram')!);
  histogram.setColors(colors.colors());

  const analysis = new CellAnalysis(view, histogram);
  view.onViewChange = () => analysis.refresh();

  // How each stitch gets its color:
  //   auto       - the yarn color closest to the stitch's average color (no histogram);
  //   brightness - by brightness range, with the histogram's lines;
  //   sharpness  - the same, on how much brightness changes around the stitch ("Contorni").
  let measure: Measure = 'auto';
  /** The GPU's measurements, and the values the histogram uses (brightness or sharpness). */
  let measured: MeasuredCells | null = null;
  let values: MeasuredCells | null = null;

  function updateValues() {
    values =
      measured && measure === 'sharpness'
        ? { ...measured, values: gradientMagnitude(measured.values, measured.columns, measured.rows) }
        : measured;
    histogram.setValues(values?.values ?? null); // reports its lines -> updatePattern
    if (measure === 'auto') updatePattern();
  }

  /**
   * Rebuild the pattern. Runs whenever new measurements arrive (pan/zoom/grid), the mode
   * changes, a histogram line is dragged, or the colors change.
   */
  function updatePattern() {
    if (!values) {
      view.setPattern(null);
      return;
    }
    const palette = colors.colors();
    const cells =
      measure === 'auto'
        ? nearestColors(values.colors, values.values, palette)
        : // No lines (too little contrast for this many colors): everything gets the first color.
          assignColors(values.values, histogram.thresholds() ?? []);
    view.setPattern({ columns: values.columns, rows: values.rows, cells, colors: palette });
  }

  analysis.onMeasured = (cells) => {
    measured = cells;
    updateValues();
  };

  histogram.onThresholdsChange = () => {
    if (measure !== 'auto') updatePattern();
  };

  colors.onChange = () => {
    histogram.setColors(colors.colors()); // reports its lines -> updatePattern
    if (measure === 'auto') updatePattern();
  };

  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="measure"]')) {
    input.addEventListener('change', () => {
      measure = input.value as Measure;
      histogram.setChartHidden(measure === 'auto');
      histogram.resetThresholds(); // brightness and sharpness have different ranges
      updateValues();
    });
  }
  histogram.setChartHidden(measure === 'auto');

  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="view-mode"]')) {
    input.addEventListener('change', () => view.setMode(input.value as ViewMode));
  }

  setUpPhoto(canvas, view, analysis);
  setUpGridSize(view);
  setUpSave(view, onSaved);
}

// --- Save ---

function setUpSave(view: PhotoView, onSaved: (id: string) => void) {
  const button = document.querySelector<HTMLButtonElement>('#save-pattern')!;
  const dialog = document.querySelector<HTMLDialogElement>('#save-dialog')!;
  const form = dialog.querySelector('form')!;
  const nameInput = document.querySelector<HTMLInputElement>('#save-name')!;
  const cancel = document.querySelector<HTMLButtonElement>('#save-cancel')!;

  button.addEventListener('click', () => {
    if (!view.currentPattern()) {
      alert('Lo schema non è ancora pronto. Aspetta un momento e riprova.');
      return;
    }
    nameInput.value = '';
    dialog.showModal();
  });

  // Cancel and Escape just close it. The form (method="dialog") closes it on submit.
  cancel.addEventListener('click', () => dialog.close());

  // Submitted with a valid name: the Save button, or Enter in the name field.
  form.addEventListener('submit', async () => {
    // Take the pattern as it is now (it may have kept updating behind the dialog).
    const current = view.currentPattern();
    if (!current) return;
    const { pattern, aspect } = current;
    const now = Date.now();
    const saved: SavedPattern = {
      id: newPatternId(),
      name: nameInput.value.trim(),
      createdAt: now,
      updatedAt: now,
      columns: pattern.columns,
      rows: pattern.rows,
      aspect,
      colors: [...pattern.colors],
      cells: pattern.cells.slice(),
      currentRow: 1,
    };
    try {
      await putPattern(saved);
    } catch {
      alert('Purtroppo non è stato possibile salvare lo schema.');
      return;
    }
    onSaved(saved.id);
  });
}

// --- Photo ---

function setUpPhoto(canvas: HTMLCanvasElement, view: PhotoView, analysis: CellAnalysis) {
  const input = document.querySelector<HTMLInputElement>('#photo-input')!;
  const chooseButton = document.querySelector<HTMLButtonElement>('#choose-photo')!;
  const changeButton = document.querySelector<HTMLButtonElement>('#change-photo')!;
  const saveButton = document.querySelector<HTMLButtonElement>('#save-pattern')!;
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
      alert('Purtroppo non è stato possibile aprire questa foto. Prova con un JPEG o un PNG.');
      return;
    }

    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = url;
    canvas.hidden = false;
    chooseButton.hidden = true;
    changeButton.hidden = false;
    saveButton.hidden = false;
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
          ? `${grid.columns} maglie × ${grid.rows} ferri`
          : `Sono più di ${MAX_STITCHES} maglie in larghezza o ferri in altezza. Prova con una maglia più grande.`;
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

// "My patterns" tab: the list of saved patterns, and the view of one pattern for knitting.

import type { SavedPattern } from '../backend/pattern';
import { getPattern, listPatterns, putPattern } from '../backend/storage';
import { PatternChart, patternThumbnail } from './pattern-chart';
import type { TabShowDetail } from './tabs';

const THUMBNAIL_SIZE = 56;
/** "Current row" view: this many stitches per line. */
const STITCHES_PER_LINE = 5;
/** Save her row this long after she stops moving the slider. */
const SAVE_DELAY_MS = 300;

export interface PatternsTab {
  /** Show one saved pattern. */
  open(id: string): Promise<void>;
}

export function setUpPatternsTab(): PatternsTab {
  const section = document.querySelector<HTMLElement>('#tab-patterns')!;
  const listScreen = document.querySelector<HTMLDivElement>('#pattern-list-screen')!;
  const emptyState = document.querySelector<HTMLDivElement>('#patterns-empty')!;
  const list = document.querySelector<HTMLUListElement>('#pattern-list')!;
  const patternScreen = document.querySelector<HTMLDivElement>('#pattern-screen')!;
  const title = document.querySelector<HTMLHeadingElement>('#pattern-title')!;
  const backButton = document.querySelector<HTMLButtonElement>('#back-to-list')!;
  const slider = document.querySelector<HTMLInputElement>('#row-input')!;
  const rowValue = document.querySelector<HTMLOutputElement>('#row-value')!;
  const rowLast = document.querySelector<HTMLSpanElement>('#row-last')!;
  const previousButton = document.querySelector<HTMLButtonElement>('#previous-row')!;
  const nextButton = document.querySelector<HTMLButtonElement>('#next-row')!;

  const patternArea = document.querySelector<HTMLDivElement>('#pattern-area')!;
  const chartCanvas = document.querySelector<HTMLCanvasElement>('#chart-canvas')!;
  const rowView = document.querySelector<HTMLDivElement>('#row-view')!;

  const chart = new PatternChart(chartCanvas);
  let current: SavedPattern | null = null;
  let showing: 'whole' | 'row' = 'whole';
  let saveTimer: number | undefined;

  // --- List ---

  async function showList() {
    flushSave();
    current = null;
    patternScreen.hidden = true;
    listScreen.hidden = false;
    section.scrollTop = 0;

    const patterns = await listPatterns();
    emptyState.hidden = patterns.length > 0;
    list.replaceChildren(...patterns.map(listItem));
  }

  function listItem(pattern: SavedPattern): HTMLLIElement {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pattern-item';

    const thumb = document.createElement('span');
    thumb.className = 'pattern-thumb';
    thumb.append(patternThumbnail(pattern, THUMBNAIL_SIZE));

    const info = document.createElement('span');
    info.className = 'pattern-info';
    const name = document.createElement('strong');
    name.textContent = pattern.name;
    const details = document.createElement('span');
    details.textContent = `Ferro ${pattern.currentRow} di ${pattern.rows} · ${pattern.columns} × ${pattern.rows} maglie`;
    info.append(name, details);

    button.append(thumb, info);
    button.addEventListener('click', () => open(pattern.id));
    item.append(button);
    return item;
  }

  // --- One pattern ---

  async function open(id: string) {
    const pattern = await getPattern(id);
    if (!pattern) {
      await showList();
      return;
    }
    flushSave();
    current = pattern;
    title.textContent = pattern.name;
    slider.max = String(pattern.rows);
    slider.value = String(pattern.currentRow);
    slider.disabled = pattern.rows < 2;
    rowLast.textContent = String(pattern.rows);
    showRow();
    chart.setPattern(pattern);
    renderRowView();

    listScreen.hidden = true;
    patternScreen.hidden = false;
    section.scrollTop = 0;
  }

  /** Update the selected-row label and its position above the slider's thumb. */
  function showRow() {
    const row = Number(slider.value);
    const max = Number(slider.max);
    rowValue.textContent = String(row);
    slider.parentElement!.style.setProperty('--fraction', String(max > 1 ? (row - 1) / (max - 1) : 0));
    previousButton.disabled = row <= 1;
    nextButton.disabled = row >= max;
  }

  slider.addEventListener('input', () => goToRow(Number(slider.value)));
  previousButton.addEventListener('click', () => goToRow(Number(slider.value) - 1));
  nextButton.addEventListener('click', () => goToRow(Number(slider.value) + 1));

  /** Make `row` the current row: slider, chart, row view, and (shortly after) storage. */
  function goToRow(row: number) {
    if (!current) return;
    row = Math.min(Math.max(row, 1), current.rows);
    slider.value = String(row);
    showRow();
    if (row === current.currentRow) return;
    current.currentRow = row;
    chart.setRow(row);
    renderRowView();
    rowView.scrollTop = 0; // a new row starts again from its first stitch
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flushSave, SAVE_DELAY_MS);
  }

  // --- Whole pattern / current row ---

  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="pattern-show"]')) {
    input.addEventListener('change', () => {
      showing = input.value as 'whole' | 'row';
      patternArea.classList.toggle('showing-row', showing === 'row');
      chartCanvas.hidden = showing === 'row';
      rowView.hidden = showing !== 'row';
      rowView.scrollTop = 0;
      renderRowView();
    });
  }

  /**
   * The current row's stitches in lines of STITCHES_PER_LINE, left to right as on the chart,
   * each line with the numbers of its first and last stitch above it.
   */
  function renderRowView() {
    if (!current || showing !== 'row') return;
    const { columns, rows, cells, colors } = current;
    const top = (rows - current.currentRow) * columns; // the row's first cell (rows are stored top first)

    const lines: HTMLDivElement[] = [];
    for (let start = 0; start < columns; start += STITCHES_PER_LINE) {
      const count = Math.min(STITCHES_PER_LINE, columns - start);
      const line = document.createElement('div');
      line.className = 'row-line';

      const labels = document.createElement('div');
      labels.className = 'row-line-labels';
      const first = document.createElement('span');
      first.textContent = String(start + 1);
      labels.append(first);
      if (count > 1) {
        const last = document.createElement('span');
        last.className = 'last';
        last.textContent = String(start + count);
        last.style.gridColumn = String(count); // over the line's last stitch, even if the line is short
        labels.append(last);
      }

      const stitches = document.createElement('div');
      stitches.className = 'row-line-stitches';
      for (let i = 0; i < count; i++) {
        const stitch = document.createElement('span');
        stitch.className = 'stitch';
        const color = colors[cells[top + start + i]];
        if (color) stitch.style.background = color;
        else stitch.classList.add('empty'); // off the photo
        stitches.append(stitch);
      }

      line.append(labels, stitches);
      lines.push(line);
    }
    rowView.replaceChildren(...lines);
  }

  /** Store her row now if a save is waiting. */
  function flushSave() {
    if (saveTimer === undefined) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (!current) return;
    current.updatedAt = Date.now();
    putPattern(current).catch(() => alert('Purtroppo non è stato possibile salvare i tuoi progressi.'));
  }

  // The app may be closed or suspended at any moment: don't lose a waiting save.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave();
  });

  backButton.addEventListener('click', showList);

  // Coming to this tab refreshes the list; tapping the tab again goes back to the list.
  section.addEventListener('tabshow', (event) => {
    const { reselected } = (event as CustomEvent<TabShowDetail>).detail;
    if (reselected || !listScreen.hidden) showList();
  });

  showList();
  return { open };
}

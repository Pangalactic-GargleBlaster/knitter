// "My patterns" tab: the list of saved patterns, and the view of one pattern for knitting.

import type { SavedPattern } from '../backend/pattern';
import { getPattern, listPatterns, putPattern } from '../backend/storage';
import { PatternChart, patternThumbnail } from './pattern-chart';
import type { TabShowDetail } from './tabs';

const THUMBNAIL_SIZE = 56;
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

  const chart = new PatternChart(document.querySelector<HTMLCanvasElement>('#chart-canvas')!);
  let current: SavedPattern | null = null;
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
    details.textContent = `Row ${pattern.currentRow} of ${pattern.rows} · ${pattern.columns} × ${pattern.rows} stitches`;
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
  }

  slider.addEventListener('input', () => {
    if (!current) return;
    showRow();
    current.currentRow = Number(slider.value);
    chart.setRow(current.currentRow);
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flushSave, SAVE_DELAY_MS);
  });

  /** Store her row now if a save is waiting. */
  function flushSave() {
    if (saveTimer === undefined) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (!current) return;
    current.updatedAt = Date.now();
    putPattern(current).catch(() => alert("Sorry, your progress couldn't be saved."));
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

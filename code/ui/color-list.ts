// The row of color swatches: tap a swatch to pick its color, "+" to add one,
// "×" to remove one (when there are more than 2), and drag a swatch to reorder.
// Order matters: the first color is used for the darkest stitches, the last for the lightest.

const MIN_COLORS = 2;
/** How far a finger/mouse must move before a press becomes a drag (instead of a tap). */
const DRAG_THRESHOLD = 6;
/** After a drag, ignore clicks for this long so the color picker doesn't open. */
const CLICK_SUPPRESS_MS = 400;

// Starting colors (dark, light), then suggestions for each color she adds.
const DEFAULT_COLORS = ['#2b2523', '#f4ecdf'];
const EXTRA_COLORS = ['#8e3b46', '#3d6b8c', '#6b8e4e', '#d9a441', '#7a5c99', '#c86b4a'];

export class ColorList {
  /** Called when a color is added, removed, changed or moved. */
  onChange?: () => void;

  private readonly addItem: HTMLLIElement;
  private suppressClicksUntil = 0;

  constructor(private readonly list: HTMLUListElement) {
    this.addItem = list.querySelector<HTMLLIElement>('#add-color-item')!;
    for (const color of DEFAULT_COLORS) this.add(color);

    this.addItem.querySelector('button')!.addEventListener('click', () => {
      this.add(this.nextSuggestedColor());
      this.onChange?.();
    });

    // A drag ends with a click on the swatch; swallow it so the color picker doesn't open.
    list.addEventListener(
      'click',
      (e) => {
        if (performance.now() < this.suppressClicksUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true,
    );
    list.addEventListener('pointerdown', (e) => this.onPointerDown(e));
  }

  colors(): string[] {
    return this.items().map((item) => item.querySelector<HTMLInputElement>('.color-picker')!.value);
  }

  private items(): HTMLLIElement[] {
    return [...this.list.querySelectorAll<HTMLLIElement>('.color-item')];
  }

  private add(color: string) {
    const item = document.createElement('li');
    item.className = 'color-item';

    const picker = document.createElement('input');
    picker.type = 'color';
    picker.value = color;
    picker.className = 'color-picker';
    picker.addEventListener('input', () => this.onChange?.());

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'remove-color';
    removeButton.textContent = '×';
    removeButton.addEventListener('click', () => {
      item.remove();
      this.refresh();
      this.onChange?.();
    });

    item.append(picker, removeButton);
    this.addItem.before(item); // "+" stays last
    this.refresh();
  }

  /** Show remove buttons only when there are more than 2 colors; update screen-reader names. */
  private refresh() {
    const items = this.items();
    items.forEach((item, i) => {
      item.querySelector('.color-picker')!.setAttribute('aria-label', `Colore ${i + 1}`);
      const removeButton = item.querySelector<HTMLButtonElement>('.remove-color')!;
      removeButton.hidden = items.length <= MIN_COLORS;
      removeButton.setAttribute('aria-label', `Rimuovi il colore ${i + 1}`);
    });
  }

  private nextSuggestedColor(): string {
    const used = new Set(this.colors().map((c) => c.toLowerCase()));
    return EXTRA_COLORS.find((c) => !used.has(c)) ?? '#888888';
  }

  // ---------- Drag to reorder ----------

  private onPointerDown(e: PointerEvent) {
    const target = e.target as Element;
    const item = target.closest<HTMLLIElement>('.color-item');
    if (!item || target.closest('.remove-color') || !e.isPrimary || e.button !== 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const listBox = this.list.getBoundingClientRect();
    // Where inside the swatch she grabbed it.
    const grabX = startX - listBox.left - item.offsetLeft;
    const grabY = startY - listBox.top - item.offsetTop;
    const orderBefore = this.colors().join();
    let dragging = false;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!dragging) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
        dragging = true;
        item.classList.add('dragging');
      }
      ev.preventDefault();
      const box = this.list.getBoundingClientRect();
      const x = ev.clientX - box.left;
      const y = ev.clientY - box.top;

      // Over another swatch? Take its place (the others shift over).
      for (const other of this.items()) {
        if (other === item) continue;
        const inside =
          x >= other.offsetLeft &&
          x < other.offsetLeft + other.offsetWidth &&
          y >= other.offsetTop &&
          y < other.offsetTop + other.offsetHeight;
        if (inside) {
          const items = this.items();
          if (items.indexOf(item) < items.indexOf(other)) other.after(item);
          else other.before(item);
          break;
        }
      }

      // Keep the swatch under the finger, wherever it now sits in the row.
      item.style.transform = `translate(${x - grabX - item.offsetLeft}px, ${y - grabY - item.offsetTop}px)`;
    };

    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (!dragging) return;
      item.classList.remove('dragging');
      item.style.transform = '';
      this.suppressClicksUntil = performance.now() + CLICK_SUPPRESS_MS;
      this.refresh();
      if (this.colors().join() !== orderBefore) this.onChange?.();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }
}

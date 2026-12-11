// "New pattern" tab: the photo area on top and the parameters below.
// Nothing is processed yet; this only collects the photo and the colors.

const MIN_COLORS = 2;

// Starting colors, then suggestions for each color she adds.
const DEFAULT_COLORS = ['#f4ecdf', '#2b2523'];
const EXTRA_COLORS = ['#8e3b46', '#3d6b8c', '#6b8e4e', '#d9a441', '#7a5c99', '#c86b4a'];

export function setUpCreateTab() {
  setUpPhoto();
  setUpColors();
}

// --- Photo ---

function setUpPhoto() {
  const input = document.querySelector<HTMLInputElement>('#photo-input')!;
  const photo = document.querySelector<HTMLImageElement>('#photo')!;
  const chooseButton = document.querySelector<HTMLButtonElement>('#choose-photo')!;
  const changeButton = document.querySelector<HTMLButtonElement>('#change-photo')!;

  chooseButton.addEventListener('click', () => input.click());
  changeButton.addEventListener('click', () => input.click());

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;

    if (photo.src) URL.revokeObjectURL(photo.src);
    photo.src = URL.createObjectURL(file);
    photo.hidden = false;
    chooseButton.hidden = true;
    changeButton.hidden = false;

    // Let her pick the same file again later and still get a change event.
    input.value = '';
  });
}

// --- Colors ---

function setUpColors() {
  const list = document.querySelector<HTMLUListElement>('#color-list')!;
  const addButton = document.querySelector<HTMLButtonElement>('#add-color')!;

  for (const color of DEFAULT_COLORS) addColor(list, color);

  addButton.addEventListener('click', () => {
    addColor(list, nextSuggestedColor(list));
  });
}

function addColor(list: HTMLUListElement, color: string) {
  const item = document.createElement('li');
  item.className = 'color-item';

  const picker = document.createElement('input');
  picker.type = 'color';
  picker.value = color;
  picker.className = 'color-picker';

  const removeButton = document.createElement('button');
  removeButton.type = 'button';
  removeButton.className = 'remove-color';
  removeButton.textContent = '×';
  removeButton.addEventListener('click', () => {
    item.remove();
    refreshColorList(list);
  });

  item.append(picker, removeButton);
  // New colors go before the "+" button, which stays last in the row.
  list.querySelector('#add-color-item')!.before(item);
  refreshColorList(list);
}

/** Show remove buttons only when there are more than 2 colors. */
function refreshColorList(list: HTMLUListElement) {
  const items = [...list.querySelectorAll<HTMLLIElement>('.color-item')];
  items.forEach((item, i) => {
    // Screen-reader names only; nothing is shown on screen.
    item.querySelector('.color-picker')!.setAttribute('aria-label', `Color ${i + 1}`);
    const removeButton = item.querySelector<HTMLButtonElement>('.remove-color')!;
    removeButton.hidden = items.length <= MIN_COLORS;
    removeButton.setAttribute('aria-label', `Remove color ${i + 1}`);
  });
}

function nextSuggestedColor(list: HTMLUListElement): string {
  const used = new Set(
    [...list.querySelectorAll<HTMLInputElement>('.color-picker')].map((p) => p.value.toLowerCase()),
  );
  return EXTRA_COLORS.find((c) => !used.has(c)) ?? '#888888';
}

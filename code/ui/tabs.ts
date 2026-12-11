// Bottom tab bar: each button has data-tab="<id of the section it shows>".

export function setUpTabs() {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.tab-bar [data-tab]');

  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const other of buttons) {
        const selected = other === button;
        other.setAttribute('aria-selected', String(selected));
        document.getElementById(other.dataset.tab!)!.hidden = !selected;
      }
      window.scrollTo(0, 0);
    });
  }
}

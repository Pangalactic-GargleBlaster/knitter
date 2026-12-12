// Bottom tab bar: each button has data-tab="<id of the section it shows>".
//
// Each time a section is shown it gets a "tabshow" event; `detail.reselected` is true when
// its tab was already selected (tapping it again, which goes back to that tab's first screen).

export interface TabShowDetail {
  reselected: boolean;
}

export interface Tabs {
  show(sectionId: string): void;
}

export function setUpTabs(): Tabs {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.tab-bar [data-tab]')];

  function show(sectionId: string) {
    let reselected = false;
    for (const button of buttons) {
      const selected = button.dataset.tab === sectionId;
      if (selected) reselected = button.getAttribute('aria-selected') === 'true';
      button.setAttribute('aria-selected', String(selected));
      document.getElementById(button.dataset.tab!)!.hidden = !selected;
    }
    window.scrollTo(0, 0);
    document
      .getElementById(sectionId)!
      .dispatchEvent(new CustomEvent<TabShowDetail>('tabshow', { detail: { reselected } }));
  }

  for (const button of buttons) {
    button.addEventListener('click', () => show(button.dataset.tab!));
  }
  return { show };
}

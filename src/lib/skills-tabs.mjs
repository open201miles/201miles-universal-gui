export const SKILLS_TAB_CHANGE = 'skills:tabchange';

const aliases = new Map([
  ['#persona-routing', 'persona-routing'],
  ['#persona-routing-panel', 'persona-routing'],
  ['#link-agent-library', 'persona-routing'],
  ['#zuordnung', 'persona-routing'],
  ['#skill-gardener', 'skill-gardener'],
  ['#skill-keeper', 'skill-gardener'],
  ['#skill-keeper-title', 'skill-gardener'],
]);

export function skillsTabForHash(hash) {
  return aliases.get(hash) ?? 'anleitungen';
}

export function mountSkillsTabs(root, view = window) {
  const tabs = [...root.querySelectorAll('[data-skills-tab]')];
  if (!tabs.length) return;
  const document = root.ownerDocument;
  let active;
  function showSelected() {
    const name = skillsTabForHash(view.location.hash);
    if (name === active) return;
    let next;
    let restoreFocus = false;
    for (const button of tabs) {
      const selected = button.dataset.skillsTab === name;
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      if (panel && !selected && panel.contains(document.activeElement)) restoreFocus = true;
      if (panel) panel.hidden = !selected;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (selected) next = button;
    }
    const actions = document.getElementById('board-actions');
    if (actions) {
      restoreFocus ||= name !== 'anleitungen' && actions.contains(document.activeElement);
      actions.hidden = name !== 'anleitungen';
    }
    active = name;
    document.dispatchEvent(new CustomEvent(SKILLS_TAB_CHANGE, {detail: name}));
    if (restoreFocus) next?.focus();
  }

  function select(button, focus = false) {
    const hash = '#' + button.dataset.skillsTab;
    if (view.location.hash !== hash) view.location.hash = hash;
    showSelected();
    if (focus) button.focus();
  }

  tabs.forEach((button, index) => {
    button.addEventListener('click', () => select(button));
    button.addEventListener('keydown', event => {
      let target;
      if (event.key === 'Home') target = tabs[0];
      if (event.key === 'End') target = tabs.at(-1);
      if (event.key === 'ArrowLeft') target = tabs[(index - 1 + tabs.length) % tabs.length];
      if (event.key === 'ArrowRight') target = tabs[(index + 1) % tabs.length];
      if (!target) return;
      event.preventDefault();
      select(target, true);
    });
  });
  view.addEventListener('hashchange', showSelected);
  showSelected();
}

if (typeof document !== 'undefined') {
  const board = document.querySelector('[data-board="skills"]');
  if (board) document.addEventListener('bach:page-connected', () => mountSkillsTabs(board), {once: true});
}

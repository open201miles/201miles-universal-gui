// SPDX-License-Identifier: MIT
import {createIconElement} from './icons.mjs';

/** @returns {HTMLElement} */
export function node(tag, className = '', text = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

// The key names the place of a control, so the focus survives a new list.
function control(tag, key, label, icon, primary) {
  const element = node(tag, primary ? 'btn btn-primary' : 'btn');
  const graphic = createIconElement(document, icon, {size: 16});
  if (graphic) element.append(graphic);
  element.append(' ' + label);
  element.dataset.key = key;
  return element;
}

export function link(key, label, icon, href, primary = false) {
  const element = /** @type {HTMLAnchorElement} */ (control('a', key, label, icon, primary));
  element.href = href;
  return element;
}

export function button(key, label, icon, action, primary = false) {
  const element = /** @type {HTMLButtonElement} */ (control('button', key, label, icon, primary));
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

/** A checkbox that shows only what the host has confirmed: `action` gets the wish, a new list brings the answer. */
export function toggle(key, label, hint, checked, action) {
  const element = node('label', 'mile-agent-toggle'), box = document.createElement('input');
  const note = node('small', 'mile-agent-toggle-hint', hint);
  note.id = 'hint-' + key;
  box.setAttribute('aria-describedby', note.id);
  box.type = 'checkbox';
  box.checked = checked;
  box.dataset.key = key;
  box.addEventListener('change', () => {
    const wish = box.checked;
    box.checked = checked;
    action(wish);
  });
  element.append(box, label);
  return [element, note];
}

export function badge(state, label, icon) {
  const element = node('span', 'mile-agent-state');
  element.dataset.state = state;
  const graphic = createIconElement(document, icon, {size: 14});
  if (graphic) element.append(graphic);
  element.append(label);
  return element;
}

/** Replace the rows of a list. The focus stays on the control with the same key, or goes to the first one in its row. */
export function replaceRows(list, rows) {
  const focused = /** @type {HTMLElement | null} */ (document.activeElement)?.dataset?.key;
  const place = [...list.children].findIndex(row => row.contains(document.activeElement));
  list.replaceChildren(...rows);
  if (place < 0) return;
  (list.querySelector(`[data-key="${CSS.escape(focused ?? '')}"]`) ?? rows[Math.min(place, rows.length - 1)]?.querySelector('[data-key]'))?.focus();
}

/** One line of facts: a label, a text, a task to link (or null) and a note. */
export function fact({label, text, task, note}, key) {
  const value = node('dd', '', text ? text + ' ' : '');
  if (task) {
    const target = /** @type {HTMLAnchorElement} */ (node('a', '', task.title));
    target.href = '/tasks?task=' + task.id;
    target.dataset.key = label + key;
    value.append(target);
  }
  if (note) value.append(node('small', '', note));
  return [node('dt', '', label), value];
}

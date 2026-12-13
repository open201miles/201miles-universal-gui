// Control icons as line/emoji pairs. The line glyph is the default; the emoji glyph is shown only when the user opts in
// (Settings > Symbolsatz, html[data-ui-icon-style="emoji"]).
//
// ORIGIN: every line glyph is a Tabler icon (@tabler/icons 3.58.0, MIT) from the single icon set in icons.mjs; see
// THIRD_PARTY_LICENSES.md. The one exception is the microphone, own (approved ticket variant B from T-20261121-379890712)
// "Schlichte Kapsel", kept as drawn and pinned by tests/mic-symbol.browser.test.mjs.

import {renderIconSvg} from './icons.mjs';

/** Control name -> Tabler icon name (see icons.mjs). */
const TABLER_NAME = Object.freeze({
  "bell": "bell",
  "bell-off": "bell-off",
  "calendar": "calendar",
  "camera": "camera",
  "contacts": "users",
  "ear": "ear",
  "edit": "pencil",
  "external": "external-link",
  "help": "help-circle",
  "mood": "mood-smile",
  "more": "dots",
  "package": "package",
  "pause": "player-pause",
  "play": "player-play",
  "plus": "plus",
  "power": "power",
  "radio": "radio",
  "refresh": "refresh",
  "save": "device-floppy",
  "send": "send",
  "speaker": "volume",
  "stop": "player-stop",
  "theme-dark": "moon",
  "theme-light": "sun",
  "theme-ocean": "ripple",
  "theme-warm": "candle",
  "trash": "trash",
  "user-assign": "clipboard-check",
});

// Approved microphone, variant B (own drawing, not from an icon library; stroke 1.75 like the rest).
const MIC_PATHS = "<rect x=\"9\" y=\"3\" width=\"6\" height=\"10.5\" rx=\"3\"/><path d=\"M6 10.5v1a6 6 0 0 0 12 0v-1M12 17.5v3.5M9.5 21h5\"/>";

const EMOJI = Object.freeze({
  "refresh": "🔄",
  "save": "💾",
  "radio": "📻",
  "mic": "🎤",
  "speaker": "🔊",
  "camera": "📷",
  "send": "📡",
  "external": "↗",
  "plus": "＋",
  "mood": "😊",
  "play": "▶",
  "pause": "⏸",
  "stop": "⏹",
  "ear": "👂",
  "bell": "🔔",
  "bell-off": "🔕",
  "package": "📦",
  "power": "⏻",
  "trash": "🗑",
  "more": "⋯",
  "edit": "✎",
  "user-assign": "📋",
  "calendar": "📅",
  "contacts": "👥",
  "help": "❓",
  "theme-dark": "🌙",
  "theme-light": "☀️",
  "theme-ocean": "🌊",
  "theme-warm": "🕯️"
});

export const ICON_NAMES = Object.freeze([...Object.keys(TABLER_NAME), 'mic'].sort());

export function iconSvgMarkup(name, size = 16) {
  if (name === 'mic') {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${MIC_PATHS}</svg>`;
  }
  return Object.hasOwn(TABLER_NAME, name) ? renderIconSvg(TABLER_NAME[name], {size}) : '';
}

export function iconEmoji(name) {
  return Object.hasOwn(EMOJI, name) ? EMOJI[name] : '';
}

/** Both glyphs in one wrapper; the shell CSS shows exactly one of them. */
export function createIconGlyph(document, name, size = 16) {
  const svg = iconSvgMarkup(name, size);
  if (!svg) return null;
  const wrap = document.createElement('span');
  wrap.className = 'icon-glyph-pair';
  wrap.setAttribute('aria-hidden', 'true');
  const line = document.createElement('span');
  line.className = 'icon-glyph icon-glyph-line';
  line.innerHTML = svg;
  const emoji = document.createElement('span');
  emoji.className = 'icon-glyph icon-glyph-emoji';
  if (name === "mic") emoji.innerHTML = svg;
  else emoji.textContent = EMOJI[name];
  wrap.append(line, emoji);
  return wrap;
}

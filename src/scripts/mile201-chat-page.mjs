import {pair, writeCopy} from '../lib/workspace-copy.mjs';
import {assignmentFacts} from '../lib/role-assignment.mjs';
import {mountAiReport} from '../lib/ai-report.mjs';
import {mountChatHandoffs} from './chat-handoff.mjs';
import {
  checkMile201Chat, MILE201_CHAT_LIMIT, mile201ChatHasHistory, mile201ChatMessage, mile201ChatNeedsModelChoice, mile201ChatTitle,
  mile201RoleSlot, newMile201ChatId, readMile201ChatHistory, sendMile201Chat,
} from '../lib/mile201-chat.mjs';

// Support headings, dividers, simple emphasis and inline code in model replies. Never
// parse markup as HTML, create links or reinterpret user input and fenced code examples.
function showAnswer(target, text) {
  if (text.length > 64000 || !/\*\*|`|^ {0,3}(?:#{1,6} |-{3,}\s*$)/m.test(text)) {
    target.textContent = text;
    return;
  }
  const tokens = /(?<![\\`])`([^`\r\n]+)`(?!`)|(?<![\\*\p{L}\p{N}])\*\*([^*`\r\n]+)\*\*(?![\p{L}\p{N}*])/gu;
  const nodes = document.createDocumentFragment();
  let fence = '', offset = 0, cursor = 0, count = 0;
  for (const line of text.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && !line.trim().slice(marker.length)) fence = '';
    } else if (!fence && line.length <= 1000 && /^ {0,3}(?:#{1,6} +\S|-{3,}\s*$)/.test(line)) {
      if (++count > 256) {
        target.textContent = text;
        return;
      }
      const heading = /^ {0,3}#{1,6} +(.*?)(?: +#+)?\s*$/.exec(line);
      const segment = document.createElement(heading ? 'strong' : 'hr');
      if (heading) segment.textContent = heading[1].replace(/\*\*|`/g, '');
      nodes.append(text.slice(cursor, offset), segment);
      cursor = offset + line.length + (heading ? 0 : 1); // a divider is a block of its own
    } else if (!fence && !line.includes('``')) {
      for (const match of line.matchAll(tokens)) {
        const value = match[1] ?? match[2];
        if (!value.trim() || (match[2] && value.trim() !== value)) continue;
        if (++count > 256) {
          target.textContent = text;
          return;
        }
        const start = offset + match.index;
        const segment = document.createElement(match[1] ? 'code' : 'strong');
        segment.textContent = value;
        nodes.append(text.slice(cursor, start), segment);
        cursor = start + match[0].length;
      }
    }
    offset += line.length + 1;
  }
  nodes.append(text.slice(cursor));
  target.replaceChildren(nodes);
}

export function mountMile201Chat(root, capabilities) {
  const slot = mile201RoleSlot(window.location.search);
  if (!slot) {
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.dataset.roleError = '';
    message.textContent = pair('Rollenverknüpfung ungültig oder nicht verfügbar. Öffne die Rolle erneut in der Bibliothek.',
      'This role link is invalid or unavailable. Open the role from your library again.');
    const back = document.createElement('a');
    back.href = '/agenten/blueprints?tab=roles';
    back.textContent = pair('Zur Bibliothek', 'Back to the library');
    root.replaceChildren(message, back);
    root.hidden = false;
    return;
  }
  const hasArchive = mile201ChatHasHistory(capabilities);
  const orders = mountChatHandoffs(root, capabilities, chat => loadTranscript(chat, {appendOlder: false}));
  const el = (name) => root.querySelector('[data-' + name + ']');
  const historyPanel = el('history');
  const sessionList = el('sessions');
  const search = el('search');
  const scroll = el('scroll');
  const log = el('log');
  const current = el('current');
  const roleTitle = document.createElement('p');
  roleTitle.className = 'mile-chat-feedback';
  roleTitle.style.overflowWrap = 'anywhere';
  roleTitle.dataset.roleContext = '';
  if (slot !== 'buddha_chat') {
    roleTitle.textContent = pair('Rollenchat', 'Role chat');
    current.after(roleTitle);
  }
  const form = el('composer');
  const input = el('input');
  const send = el('send');
  const older = el('older');
  const firstView = window.matchMedia('(max-width: 760px)');
  const conversations = new Map();

  let active;
  let readinessRequest;
  let historyRequest;
  let transcriptRequest;
  let archiveRows = [];
  let archiveOffset = 0;
  let archiveHasMore = false;
  let archiveFailed = false;
  let ready = false;
  let sending = false;
  let checking = false;
  let pendingPrompt = '';

  function status(text, error = false) {
    writeCopy(el('status-text'), text);
    el('error-icon').hidden = !error;
    el('status').dataset.error = String(error);
  }

  function syncControls() {
    el('ready-state').hidden = !ready || sending || checking;
    el('recovery').hidden = (ready && !active?.needsTranscript && !active?.uncertain) || sending || checking;
    el('retry').disabled = !!transcriptRequest;
    el('new').disabled = sending;
    input.readOnly = sending;
    send.disabled = !ready || sending || checking || !!transcriptRequest || !input.value.trim() || !!active?.needsTranscript || !!active?.uncertain;
    older.hidden = !active?.hasOlder;
    older.disabled = sending || !!transcriptRequest;
    el('history-more').hidden = !archiveHasMore && !archiveFailed;
    writeCopy(el('history-more'), archiveFailed ? 'Verläufe erneut laden' : 'Weitere Verläufe laden');
    el('history-more').disabled = !!historyRequest || sending;
    for (const button of sessionList.querySelectorAll('button')) button.disabled = sending;
  }

  function filterSessions() {
    const normalize = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('de').replace(/ß/g, 'ss');
    const words = normalize(search.value).trim().split(/\s+/).filter(Boolean);
    let matches = 0;
    for (const row of sessionList.children) {
      const title = normalize(row.querySelector('[data-session-title]').textContent);
      row.hidden = !words.every(word => title.includes(word));
      if (!row.hidden) matches++;
    }
    writeCopy(el('filter-status'), words.length && !matches ? 'Kein Treffer in den geladenen Verläufen.' : '');
  }

  function renderSessions() {
    const archived = new Map(archiveRows.map(row => [row.chat_id, row]));
    const local = [...conversations.values()].reverse()
      .filter(chat => chat.draft || chat.uncertain || chat.turns.length);
    const ids = new Set([...local.map(chat => chat.id), ...archived.keys()]);
    const list = document.createDocumentFragment();
    for (const id of ids) {
      const row = el('session-template').content.firstElementChild.cloneNode(true);
      const chat = conversations.get(id);
      const server = archived.get(id);
      const button = row.querySelector('button');
      button.dataset.session = id;
      if (id === active?.id) button.setAttribute('aria-current', 'true');
      button.disabled = sending;
      const heading = row.querySelector('[data-session-title]');
      const title = chat?.title || mile201ChatTitle(server?.title || chat?.draft || '');
      if (title) heading.textContent = title;
      else writeCopy(heading, 'Entwurf');
      const count = chat?.title && chat.turns.length ? Math.max(chat.turns.length, server?.turn_count ?? 0) : server?.turn_count ?? 0;
      const replyCount = count === 1 ? '1 Antwort' : count + ' Antworten';
      writeCopy(row.querySelector('[data-session-count]'), chat?.uncertain ? 'Senden prüfen'
        : chat?.draft ? 'Entwurf' : replyCount);
      list.append(row);
    }
    const focused = document.activeElement?.dataset.session;
    sessionList.replaceChildren(list);
    el('filter').hidden = !search.value && ids.size < 5 && !archiveHasMore;
    filterSessions();
    if (focused && historyPanel.open) {
      [...sessionList.querySelectorAll('button')].find(button => button.dataset.session === focused)?.focus();
    }
  }

  function appendMessage(target, role, content, assignment) {
    const item = el('message-template').content.firstElementChild.cloneNode(true);
    item.dataset.role = role;
    writeCopy(item.querySelector('[data-report]'), 'Antwort melden');
    writeCopy(item.querySelector('[data-author]'), role === 'user' ? 'Du' : 'Lokales Modell');
    const message = item.querySelector('[data-message]');
    const report = item.querySelector('[data-report]');
    if (role === 'assistant') {
      showAnswer(message, content);
      if (assignment) {
        const panel = document.createElement('details'), title = document.createElement('summary');
        panel.dataset.roleAssignment = '';
        title.textContent = pair('Fachrolle und Modell', 'Role and model');
        panel.append(title);
        for (const {label, name, note} of assignmentFacts(assignment)) {
          const line = document.createElement('div'), key = document.createElement('strong');
          key.textContent = label;
          line.append(key, document.createTextNode([name, note].filter(Boolean).join(' · ')));
          panel.append(line);
        }
        message.after(panel);
      }
      report.addEventListener('click', () => openReport(content));
    } else {
      message.textContent = content;
      report.remove();
    }
    target.append(item);
    return item;
  }

  const openReport = mountAiReport(el('report-dialog'));

  // Keep the last reply in view as the transcript reflows. Leave the scroll
  // position alone when the reader has moved up to earlier messages.
  let followLatest = true;
  let size = '';
  const measure = () => scroll.scrollHeight + 'x' + scroll.clientHeight;
  scroll.addEventListener('scroll', () => {
    const atEnd = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 2;
    // A layout that changed before this event arrived moved the end, not the reader.
    if (atEnd || size === measure()) followLatest = atEnd;
    size = measure();
  });
  const resize = new ResizeObserver(() => {
    if (followLatest) scroll.scrollTop = scroll.scrollHeight;
    size = measure();
  });
  resize.observe(scroll);
  resize.observe(log);

  function renderTranscript({preserveScroll = false} = {}) {
    followLatest = !preserveScroll;
    const position = scroll.scrollHeight - scroll.scrollTop;
    orders?.reset();
    const rows = document.createDocumentFragment();
    for (const turn of active.turns) {
      appendMessage(rows, 'user', turn.prompt);
      const reply = appendMessage(rows, 'assistant', turn.answer, turn.assignment);
      orders?.attach(reply, active, turn);
    }
    if (pendingPrompt) appendMessage(rows, 'user', pendingPrompt);
    log.replaceChildren(rows);
    if (active.title) current.textContent = active.title;
    else writeCopy(current, active.uncertain ? 'Entwurf prüfen' : 'Worum geht es?');
    scroll.scrollTop = preserveScroll ? scroll.scrollHeight - position : scroll.scrollHeight;
    size = measure();
  }

  async function fetchArchive(reset = true) {
    const message = el('history-status');
    if (!hasArchive) {
      writeCopy(message, 'Gespräche seit dem Öffnen dieser Seite');
      return;
    }
    historyRequest?.abort();
    const request = new AbortController();
    historyRequest = request;
    writeCopy(message, 'Verläufe werden geladen …');
    syncControls();
    try {
      const result = await readMile201ChatHistory({slot, offset: reset ? 0 : archiveOffset, signal: request.signal});
      if (historyRequest !== request) return;
      archiveRows = reset ? result.sessions : [...archiveRows, ...result.sessions];
      archiveOffset = (reset ? 0 : archiveOffset) + result.sessions.length;
      archiveHasMore = result.hasMore && result.sessions.length > 0;
      archiveFailed = false;
      writeCopy(message, archiveRows.length ? '' : 'Keine gespeicherten Chats gefunden.');
      renderSessions();
    } catch {
      if (historyRequest !== request) return;
      archiveHasMore = false;
      archiveFailed = true;
      writeCopy(message, 'Gespeicherte Verläufe konnten nicht geladen werden.');
    } finally {
      if (historyRequest === request) {
        historyRequest = null;
        syncControls();
      }
    }
  }

  async function loadTranscript(chat, {appendOlder = false} = {}) {
    transcriptRequest?.abort();
    const request = new AbortController();
    transcriptRequest = request;
    const message = el('transcript-status');
    writeCopy(message, 'Nachrichten werden geladen …');
    syncControls();
    try {
      const result = await readMile201ChatHistory({
        chatId: chat.id, offset: appendOlder ? chat.historyOffset : 0, signal: request.signal,
      });
      if (transcriptRequest !== request || active !== chat) return false;
      const existing = new Set(chat.turns.map(turn => turn.sequence));
      chat.turns = appendOlder ? [...result.turns.filter(turn => !existing.has(turn.sequence)), ...chat.turns] : result.turns;
      chat.historyOffset = (appendOlder ? chat.historyOffset : 0) + result.turns.length;
      chat.hasOlder = result.hasMore && result.turns.length > 0;
      chat.needsTranscript = false;
      writeCopy(message, '');
      if (!chat.title && chat.turns.length) chat.title = mile201ChatTitle(chat.turns[0].prompt);
      if (!appendOlder && ready && !chat.uncertain) status('');
      renderTranscript({preserveScroll: appendOlder});
      return true;
    } catch (error) {
      if (transcriptRequest !== request || active !== chat) return false;
      if (chat.uncertain && !chat.turns.length && !chat.needsTranscript && error?.code === 'gui_chat_not_found') {
        writeCopy(message, 'Dieser Entwurf hat noch keine gespeicherte Antwort.');
        return true;
      }
      writeCopy(message, error?.status === 404
        ? 'Dieser Verlauf ist nicht mehr verfügbar.'
        : 'Nachrichten konnten nicht geladen werden.');
      return false;
    } finally {
      if (transcriptRequest === request && active === chat) {
        transcriptRequest = null;
        syncControls();
      }
    }
  }

  async function checkReadiness() {
    readinessRequest?.abort();
    const request = new AbortController();
    readinessRequest = request;
    const chat = active;
    checking = true;
    ready = false;
    status('Lokales Modell wird geprüft …');
    syncControls();
    try {
      const result = await checkMile201Chat(chat.id, {signal: request.signal});
      if (readinessRequest !== request || active !== chat) return;
      ready = result.ready;
      if (ready && result.role) {
        roleTitle.textContent = pair('Rollenchat · ', 'Role chat · ') + result.role.title
          + result.role.sources.map(source => ' · @' + source).join('');
      }
      el('choose-model').hidden = !mile201ChatNeedsModelChoice(result);
      if (ready && chat.uncertain) status('Die letzte Antwort ist unbestätigt. Prüfe den Verlauf erneut.', true);
      else if (ready) status(chat.needsTranscript ? 'Lade den Gesprächsverlauf vor dem Senden.' : '');
      else status(mile201ChatMessage(result), true);
    } catch (error) {
      if (readinessRequest === request && active === chat) status(mile201ChatMessage(error), true);
    } finally {
      if (readinessRequest === request && active === chat) {
        readinessRequest = null;
        checking = false;
        syncControls();
      }
    }
  }

  function chooseChat(id, {focusInput = false, focusHeading = false} = {}) {
    if (sending) return;
    if (active) active.draft = input.value;
    transcriptRequest?.abort();
    transcriptRequest = null;
    const server = archiveRows.find(row => row.chat_id === id);
    if (!conversations.has(id)) {
      conversations.set(id, {
        id, title: mile201ChatTitle(server?.title || ''), draft: '', turns: [], hasOlder: false,
        historyOffset: 0, needsTranscript: Boolean(server), uncertain: false,
      });
    }
    active = conversations.get(id);
    input.value = active.draft;
    el('transcript-status').textContent = '';
    renderTranscript();
    renderSessions();
    if (focusInput) input.focus();
    if (focusHeading) current.focus();
    if (active.needsTranscript) void loadTranscript(active);
    void checkReadiness();
  }

  async function retryChat() {
    if (sending) return;
    const chat = active;
    const requiresReadback = chat.uncertain;
    if (hasArchive && (chat.needsTranscript || requiresReadback)) {
      const loaded = await loadTranscript(chat);
      if (chat !== active) return;
      if (!loaded) return;
    }
    await checkReadiness();
    if (chat === active && ready && requiresReadback) {
      chat.uncertain = false;
      const samePrompt = chat.turns.at(-1)?.prompt === input.value;
      status(samePrompt ? 'Der Verlauf enthält bereits eine Antwort auf deinen Entwurf.'
        : hasArchive ? 'Prüfe den bisherigen Verlauf. Dein Entwurf ist erhalten.'
        : 'Ohne gespeicherten Verlauf bleibt die Zustellung unklar. Dein Entwurf ist erhalten.');
      renderTranscript();
      renderSessions();
      syncControls();
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (sending || checking || !ready || transcriptRequest || active.needsTranscript || active.uncertain || !input.value.trim()) return;
    if (Array.from(input.value).length > MILE201_CHAT_LIMIT) {
      status('Die Nachricht darf höchstens 16.000 Zeichen enthalten.', true);
      input.focus();
      return;
    }
    const chat = active;
    const prompt = input.value;
    let posting = false;
    sending = true;
    syncControls();
    status('Lokales Modell wird geprüft …');
    try {
      const result = await sendMile201Chat(chat.id, prompt, {
        onSending() {
          posting = true;
          pendingPrompt = prompt;
          renderTranscript();
          status('Warte auf die Antwort des lokalen Modells …');
        },
      });
      if (!result.ready) {
        ready = false;
        status(mile201ChatMessage(result), true);
        return;
      }
      chat.turns.push({prompt, answer: result.answer, assignment: result.assignment, sequence: result.sequence});
      if (chat.historyOffset) chat.historyOffset += 1;
      if (!chat.title) chat.title = mile201ChatTitle(prompt);
      input.value = '';
      chat.draft = '';
      chat.uncertain = false;
      status(result.source ? pair('Antwort von ', 'Reply from ') + result.source : 'Antwort empfangen.');
      void fetchArchive();
    } catch (error) {
      chat.uncertain = error?.uncertain || error?.code === 'gui_chat_concurrent_turn';
      ready = posting && !chat.uncertain && error?.status === 502;
      const message = error?.uncertain ? 'Das Senden konnte nicht bestätigt werden.' : mile201ChatMessage(error);
      status(message + ' Dein Entwurf ist erhalten.', true);
    } finally {
      sending = false;
      pendingPrompt = '';
      renderTranscript();
      renderSessions();
      syncControls();
      input.focus();
    }
  }

  historyPanel.open = !firstView.matches;
  firstView.addEventListener('change', event => { historyPanel.open = !event.matches; });
  el('new').addEventListener('click', () => chooseChat(newMile201ChatId(slot), {focusInput: true}));
  el('retry').addEventListener('click', () => void retryChat());
  el('history-more').addEventListener('click', () => void fetchArchive(archiveFailed));
  older.addEventListener('click', () => void loadTranscript(active, {appendOlder: true}));
  search.addEventListener('input', filterSessions);
  sessionList.addEventListener('click', event => {
    const button = event.target.closest('[data-session]');
    if (!button || sending) return;
    if (firstView.matches) historyPanel.open = false;
    chooseChat(button.dataset.session, {focusHeading: true});
  });
  input.addEventListener('input', syncControls);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!send.disabled) form.requestSubmit();
  });
  form.addEventListener('submit', event => void submit(event));
  root.hidden = false;
  chooseChat(newMile201ChatId(slot));
  void fetchArchive();
}

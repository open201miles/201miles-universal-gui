import {parseChatParams, newChatId, loadChatReadiness, sendChatMessage, describeSendError, forkSession, resumeWorker,
  describeWorkerResume, describeWorkerResumeError, isProblem, continueMode, ChatSendError} from '../lib/chat-client.mjs';
import {loadSessionPage, loadSession} from '../lib/transcript-history.mjs';
import {createPromptClient, failureOf, MAX_DRAFT_LENGTH} from '../lib/prompt-library.mjs';

const $ = id => document.getElementById(id);
const node = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = String(text); if (cls) n.className = cls; return n; };
const stamp = value => { const d = new Date(value ?? ''); return Number.isFinite(d.getTime()) ? d.toLocaleString('de-DE', {dateStyle: 'short', timeStyle: 'short'}) : 'Zeit nicht erfasst'; };
const SOURCE_LABEL = {user: 'Ich', buddha: 'Buddha', worker: 'Worker', system: 'System'};
const titleKey = text => text.normalize('NFC').toLocaleLowerCase('de-DE');

function initialize() {
  const log = $('chat-messages'), input = $('chat-input'), form = $('chat-composer'), sendBtn = $('chat-send-btn');
  const statusEl = $('chat-status'), slotSelect = $('chat-slot-select'), listEl = $('chat-history-list');
  if (!log || !form) return;
  const params = parseChatParams(location.search);
  const wanted = params.slotId ?? params.agent;
  const state = {source: wanted ? 'all' : 'user', problems: false, offset: 0, rows: [], counts: null, hasMore: false, slot: 'buddha_chat',
    slotFilter: wanted || null, chatId: '', viewing: null, epoch: 0, listRequest: null, historyQuery: '', pendingSlotEpoch: null};
  const searchInput = $('chat-history-query'), clearSearch = $('chat-history-clear'), more = $('chat-history-more');
  const modelChoice = $('chat-model-choice'), modelSelect = $('chat-model-select');
  let modelRequest, modelOptions = [];
  const quickPrompts = $('chat-quick-prompts'), promptToggle = $('chat-prompts-toggle'), promptPanel = $('chat-prompts-panel');
  const promptChoice = $('chat-prompt-choice'), promptSelect = $('chat-prompt-select');
  const promptInsert = $('chat-prompt-insert'), promptStatus = $('chat-prompt-status');
  const promptClient = createPromptClient((url, options) => fetch(url, {...options, cache: 'no-store'}));
  let promptAvailability = 'unknown', promptVersion = 0;

  // The slot chosen by a deep link joins the list of slots (the backend decides whether it is usable).
  if (wanted && ![...slotSelect.options].some(o => o.value === wanted)) slotSelect.append(new Option(wanted, wanted));
  if (wanted) state.slot = wanted;
  slotSelect.value = state.slot;
  const storageKey = () => 'bach_slot_chat_' + state.slot + '_role'; // same key the former chat page used
  const remember = () => { try { localStorage.setItem(storageKey(), state.chatId); } catch { /* storage may be off */ } };
  const remembered = () => { try { return localStorage.getItem(storageKey()) || ''; } catch { return ''; } };

  const setStatus = (text, error = false) => { statusEl.textContent = text; statusEl.dataset.error = String(error); };
  function setComposer(enabled, hint) {
    input.disabled = !enabled; syncSendButton();
    if (!enabled) closeQuickPrompts();
    updateQuickPromptsVisibility();
    input.placeholder = enabled ? 'Nachricht eingeben oder per Diktat sprechen …' : hint;
  }

  function updateQuickPromptsVisibility() {
    quickPrompts.hidden = input.disabled || !state.chatId || !['available', 'error'].includes(promptAvailability);
  }
  function closeQuickPrompts() {
    promptVersion++;
    promptPanel.hidden = true;
    promptToggle.setAttribute('aria-expanded', 'false');
    promptSelect.value = '';
    promptSelect.disabled = false;
    promptInsert.disabled = true;
  }
  function promptError(error) {
    return error.status ? failureOf(error.status).label : (error.kind === 'network'
      ? failureOf(0).label : 'Antwort der Prompt-Bibliothek ungültig.');
  }
  async function loadQuickPrompts() {
    promptStatus.textContent = 'Prompts werden geladen …';
    try {
      const {prompts} = await promptClient.list();
      promptSelect.replaceChildren(new Option('Prompt auswählen', ''),
        ...prompts.map(prompt => new Option(prompt.name, String(prompt.id))));
      promptChoice.hidden = promptInsert.hidden = !prompts.length;
      promptInsert.disabled = true;
      promptStatus.textContent = prompts.length ? '' : 'Keine Prompts in der Bibliothek.';
      promptAvailability = 'available';
    } catch (error) {
      promptAvailability = error.status === 404 ? 'missing' : 'error';
      promptStatus.textContent = promptError(error);
    }
    updateQuickPromptsVisibility();
  }
  promptToggle.addEventListener('click', () => {
    if (!promptPanel.hidden) { closeQuickPrompts(); return; }
    promptPanel.hidden = false;
    promptToggle.setAttribute('aria-expanded', 'true');
  });
  quickPrompts.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || promptPanel.hidden) return;
    event.preventDefault();
    closeQuickPrompts();
    promptToggle.focus();
  });
  promptSelect.addEventListener('change', () => {
    promptInsert.disabled = !promptSelect.value;
    promptStatus.textContent = '';
  });
  promptInsert.addEventListener('click', async () => {
    if (input.disabled || promptPanel.hidden || promptInsert.disabled || !promptSelect.value) return;
    const id = Number(promptSelect.value), epoch = state.epoch, version = promptVersion;
    const isCurrent = () => !input.disabled && state.epoch === epoch && version === promptVersion;
    promptSelect.disabled = promptInsert.disabled = true;
    promptStatus.textContent = 'Prompt wird geladen …';
    try {
      const {prompt} = await promptClient.get(id);
      if (!isCurrent()) return;
      if (prompt.id !== id || !prompt.text.trim()) {
        promptStatus.textContent = 'Kein passender Prompt-Text verfügbar.';
        return;
      }
      const separator = input.value && !input.value.endsWith('\n') ? '\n\n' : '';
      if (input.value.length + separator.length + prompt.text.length > MAX_DRAFT_LENGTH) {
        promptStatus.textContent = 'Der Entwurf wäre mit diesem Prompt zu groß.';
        return;
      }
      input.value += separator + prompt.text;
      input.dispatchEvent(new Event('input', {bubbles: true}));
      closeQuickPrompts();
      input.focus();
      setStatus('Prompt in den Entwurf eingefügt.');
    } catch (error) {
      if (isCurrent()) promptStatus.textContent = promptError(error);
    } finally {
      if (isCurrent()) {
        promptSelect.disabled = false;
        promptInsert.disabled = false;
      }
    }
  });

  function hideModelChoices() {
    modelRequest?.abort();
    modelOptions = [];
    modelChoice.hidden = true;
  }
  async function refreshModelChoices() {
    hideModelChoices();
    const {chatId, epoch, slot} = state;
    if (slot !== 'buddha_chat' || !/^slot:buddha_chat:[a-f0-9]{32}$/.test(chatId)) return;
    const request = new AbortController();
    modelRequest = request;
    try {
      const readiness = await loadChatReadiness(chatId, {signal: request.signal, model: state.requestedModel});
      if (request.signal.aborted || state.epoch !== epoch || state.chatId !== chatId || readiness?.chat_id !== chatId) return;
      const catalogue = readiness.personal_models;
      const modelName = value => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 200;
      if (catalogue?.schema !== 'mile201.personal-chat-models.v1' || !modelName(catalogue.selected_model) ||
          !Array.isArray(catalogue.options) || catalogue.options.length > 16 || !catalogue.options.every(modelName)) return;
      const {selected_model: selected, options} = catalogue;
      if (!options.some(name => name !== selected)) return;
      modelOptions = [...new Set(options)];
      const optionNodes = modelOptions.map(name => new Option(name, name));
      if (!modelOptions.includes(selected)) {
        const unavailable = new Option(selected + ' · nicht verfügbar', selected);
        unavailable.disabled = true;
        optionNodes.unshift(unavailable);
      }
      modelSelect.replaceChildren(...optionNodes);
      modelSelect.value = selected;
      modelChoice.hidden = false;
    } catch { /* Older or temporarily unavailable hosts keep the normal composer. */ }
  }

  function bubble(role, author, text, extra) {
    const div = node('div', undefined, 'chat-bubble chat-bubble-' + role);
    div.append(node('div', author, 'chat-bubble-author'));
    div.append(node('div', text, 'chat-bubble-text'));
    if (extra) div.append(extra);
    log.append(div);
    log.scrollTop = log.scrollHeight;
    return div;
  }
  function renderMessages(messages) {
    log.replaceChildren();
    const visible = messages.filter(m => m.role !== 'tool');
    if (!visible.length) log.append(node('p', 'Keine sichtbaren Nachrichten gespeichert.', 'text-muted'));
    for (const m of visible) {
      const failed = m.answer_status === 'failed';
      const b = bubble(m.role === 'user' ? 'user' : 'assistant', (m.role === 'user' ? 'Du' : 'Agent') + (failed ? ' · Fehlgeschlagen' : ''), m.content || 'Kein sichtbarer Ausgabetext gespeichert.');
      if (failed) b.classList.add('chat-bubble-failed');
    }
  }
  function greeting() {
    log.replaceChildren();
    bubble('assistant', 'Buddha Chat', 'Neuer Chat. Schreib unten eine Nachricht oder wähle links einen früheren Verlauf.');
  }

  // ---- history list
  function renderCounts() {
    for (const button of document.querySelectorAll('[data-chat-source]')) {
      const key = button.dataset.chatSource;
      button.setAttribute('aria-pressed', String(key === state.source));
      button.querySelector('.chat-count').textContent = state.counts ? String(state.counts[key]) : '';
    }
  }
  function renderList() {
    renderCounts();
    listEl.replaceChildren();
    for (const row of state.rows) {
      const li = node('li');
      const button = node('button', undefined, 'chat-history-item'); button.type = 'button'; button.dataset.snapshotId = String(row.id);
      if (state.viewing?.id === row.id) button.setAttribute('aria-current', 'true');
      button.append(node('span', row.name || 'Gespeicherter Dialog', 'chat-history-name'));
      const meta = node('span', undefined, 'chat-history-meta');
      meta.append(stamp(row.created_at) + ' · ' + row.stored_message_count + ' Nachrichten' + (row.archived ? ' · archiviert' : ''));
      if (isProblem(row)) {
        const parts = [];
        if (row.failed_count > 0) parts.push(row.failed_count + (row.failed_count === 1 ? ' Fehler' : ' Fehler'));
        if (row.return_count >= 3) parts.push(row.return_count + 'x zurückgegeben');
        if (row.flapping) parts.push('wechselt hin und her');
        meta.append(node('span', parts.join(', '), 'chat-problem'));
      }
      button.append(meta);
      button.addEventListener('click', () => openSession(row.id));
      li.append(button); listEl.append(li);
    }
    more.hidden = !state.hasMore;
    more.textContent = state.historyQuery ? 'Weitere Treffer suchen' : 'Weitere Verläufe laden';
  }
  function finishSlotSelection(slot, newest) {
    if (slot !== state.slot || state.pendingSlotEpoch !== state.epoch) return;
    state.pendingSlotEpoch = null;
    if (newest) openSession(newest.id);
    else startNewChat();
  }
  async function refreshList(reset = true) {
    state.listRequest?.abort();
    const request = new AbortController();
    state.listRequest = request;
    const query = state.historyQuery;
    const needle = titleKey(query);
    if (reset) { state.offset = 0; state.rows = []; state.hasMore = false; renderList(); }
    more.setAttribute('aria-disabled', 'true');
    clearSearch.hidden = !query;
    const note = $('chat-history-state');
    note.hidden = false; note.dataset.error = 'false';
    note.textContent = query ? 'Verlaufstitel werden durchsucht …' : 'Verläufe werden geladen …';
    const pageOptions = {limit: query ? 100 : 25, source: state.source, problems: state.problems,
      ...(state.slotFilter ? {slot_id: state.slotFilter} : {}), signal: request.signal};
    let firstPage;
    try {
      // Scan list metadata, crossing pages without a match.
      const initialMatches = state.rows.length;
      const seen = new Set(state.rows.map(row => row.id));
      do {
        const data = await loadSessionPage({...pageOptions, offset: state.offset});
        if (request.signal.aborted) return;
        if (data.has_more && !data.sessions.length) throw new Error('Die nächste Seite konnte nicht bestätigt werden.');
        if (state.offset === 0) finishSlotSelection(pageOptions.slot_id, data.sessions[0]);
        firstPage ??= data;
        for (const row of data.sessions) {
          if (seen.has(row.id) || (needle && !titleKey(row.name).includes(needle))) continue;
          seen.add(row.id);
          state.rows.push(row);
        }
        state.counts = data.source_counts ?? null;
        state.hasMore = data.has_more;
        state.offset += data.sessions.length;
      } while (needle && state.hasMore && state.rows.length === initialMatches);
      if (query) {
        note.textContent = state.rows.length
          ? `${state.rows.length} Treffer für „${query}“.`
          : `Keine Verlaufstitel mit „${query}“ in dieser Auswahl.`;
      } else {
        note.hidden = state.rows.length > 0;
        if (!state.rows.length) note.textContent = state.problems ? 'Keine Verläufe mit Problemen in dieser Auswahl.' : 'Keine Verläufe in dieser Auswahl.';
      }
      renderList();
      return firstPage;
    } catch (error) {
      if (request.signal.aborted) return;
      if (state.offset === 0) finishSlotSelection(pageOptions.slot_id);
      note.dataset.error = 'true';
      note.textContent = (query ? 'Suche unvollständig: ' : 'Verläufe nicht verfügbar: ') + error.message;
      renderList();
    } finally {
      if (state.listRequest === request) {
        state.listRequest = null;
        more.removeAttribute('aria-disabled');
      }
    }
  }

  // ---- opening and continuing a stored session
  let sessionRead = null;
  function cancelSessionRead() {
    sessionRead?.controller.abort();
    sessionRead = null;
  }
  function setActions(row) {
    const bar = $('chat-session-bar'); bar.replaceChildren();
    if (!row) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.append(node('strong', row.name || 'Gespeicherter Dialog'));
    bar.append(node('span', SOURCE_LABEL[row.source] + ' · ' + stamp(row.created_at) + (row.archived ? ' · archiviert' : ''), 'text-muted'));
    const mode = continueMode(row);
    const act = (label, handler) => { const b = node('button', label, 'btn btn-secondary btn-sm'); b.type = 'button'; b.addEventListener('click', handler); bar.append(b); };
    if (mode === 'in-place') bar.append(node('span', 'Du schreibst in diesem Chat weiter.', 'text-muted'));
    if (mode === 'fork') act('Als neuen Chat fortsetzen', () => continueAsFork(row));
    if (mode === 'worker') act('Worker fortsetzen', () => continueWorker(row));
    if (mode === 'none') bar.append(node('span', 'Dieser Verlauf ist nur zum Lesen.', 'text-muted'));
  }
  function openSession(id) {
    const epoch = ++state.epoch;
    hideModelChoices();
    const composerWasEnabled = sessionRead?.pending ? sessionRead.composerWasEnabled : !input.disabled;
    const previousHint = sessionRead?.pending ? sessionRead.previousHint : input.placeholder;
    cancelSessionRead();
    const controller = new AbortController();
    const read = {controller, composerWasEnabled, previousHint, pending: null};
    sessionRead = read;
    setComposer(false, 'Verlauf wird geladen …');
    setStatus('Verlauf wird geladen …');
    read.pending = loadSession(id, null, {signal: controller.signal}).then(data => {
      if (epoch !== state.epoch) return;
      const row = {id, name: data.name, chat_id: data.chat_id ?? '', source: data.chat_source ?? 'system', archived: data.archived === true, created_at: data.created_at};
      state.viewing = row;
      renderMessages(data.messages); setActions(row);
      const mode = continueMode(row);
      if (mode === 'in-place') {
        state.chatId = row.chat_id; state.requestedModel = undefined; remember(); setComposer(true);
        refreshModelChoices();
      }
      else setComposer(false, 'Zum Weiterschreiben „Als neuen Chat fortsetzen“ wählen oder links „Neuer Chat“.');
      setStatus('Verlauf geladen: ' + data.messages.filter(m => m.role !== 'tool').length + ' sichtbare Nachrichten.');
      renderList();
    }).catch(error => {
      if (epoch === state.epoch) {
        setComposer(composerWasEnabled, previousHint);
        if (composerWasEnabled) refreshModelChoices();
        setStatus('Verlauf nicht verfügbar: ' + error.message, true);
      }
    }).finally(() => { read.pending = null; });
    return read.pending;
  }
  async function continueAsFork(row) {
    const epoch = state.epoch;
    const chatId = newChatId(state.slot);
    setStatus('Chat wird fortgesetzt …');
    try {
      await forkSession(chatId, row.id);
      if (state.epoch !== epoch) return;
      state.chatId = chatId; state.requestedModel = undefined; remember(); state.viewing = null; setActions(null); setComposer(true);
      refreshModelChoices();
      setStatus('Als neuer Chat fortgesetzt. Du kannst weiterschreiben.');
      await refreshList();
    } catch (error) {
      if (state.epoch !== epoch) return;
      setStatus(error instanceof ChatSendError ? 'Fortsetzen fehlgeschlagen' + (error.status ? ' (HTTP ' + error.status + ')' : '') + (error.reason ? ': ' + error.reason : '') : error.message, true);
    }
  }
  async function continueWorker(row) {
    if (!confirm('Den Worker „' + row.chat_id + '“ mit diesem Verlauf neu starten?')) return;
    const epoch = state.epoch;
    setStatus('Worker wird fortgesetzt …');
    try {
      const receipt = await resumeWorker(row.id, row.chat_id);
      if (state.epoch === epoch) setStatus(describeWorkerResume(receipt, row.chat_id));
    } catch (error) {
      if (state.epoch === epoch) setStatus(describeWorkerResumeError(error), true);
    }
  }
  function startNewChat(model) {
    closeQuickPrompts();
    cancelSessionRead();
    state.epoch++; state.pendingSlotEpoch = null; state.viewing = null; state.chatId = newChatId(state.slot); remember();
    state.requestedModel = model;
    setActions(null); greeting(); setComposer(true); setStatus('Neuer Chat im Steckplatz „' + state.slot + '“.'); renderList(); input.focus();
    refreshModelChoices();
  }

  // ---- sending
  const pendingChats = new Set();
  let draftRevision = 0;
  input.addEventListener('input', () => { draftRevision++; });
  function syncSendButton() {
    sendBtn.disabled = input.disabled || pendingChats.has(state.chatId);
  }
  async function send(text) {
    const targetChatId = state.chatId, targetSlot = state.slot, targetSnapshotId = state.viewing?.id, epoch = state.epoch;
    if (!targetChatId || pendingChats.has(targetChatId) || input.disabled || !text) return;
    const isCurrentChat = () => !input.disabled && state.chatId === targetChatId &&
      (targetSnapshotId === undefined || state.viewing?.id === targetSnapshotId);
    const submittedDraft = input.value, submittedRevision = ++draftRevision;
    pendingChats.add(targetChatId);
    syncSendButton();
    const retry = log.querySelector('.chat-bubble-error'); retry?.remove();
    const sent = bubble('user', 'Du', text);
    setStatus('Sende Nachricht …');
    try {
      let answer, failure;
      try {
        answer = await sendChatMessage(text, targetChatId, {
          model: state.requestedModel,
          onReadiness: readiness => {
            if (state.epoch === epoch && isCurrentChat() && (readiness.load_required === true || readiness.readiness_state === 'startable')) {
              setStatus('Buddha wird gestartet; die erste Antwort kann länger dauern.');
            }
          },
        });
      } catch (error) {
        if (!(error instanceof ChatSendError)) throw error;
        failure = error;
      }
      if (!failure && draftRevision === submittedRevision && input.value === submittedDraft && submittedDraft.trim() === text) {
        input.value = '';
      }
      // The selected snapshot may have changed while the POST was in flight.
      while (sessionRead?.pending) await sessionRead.pending;
      if (!isCurrentChat()) return;
      const currentEpoch = state.epoch;
      if (failure) {
        const attempted = log.contains(sent) ? sent : bubble('user', 'Du', text);
        const again = node('button', 'Erneut senden', 'btn btn-secondary btn-sm'); again.type = 'button';
        const shown = bubble('error', 'Fehler', describeSendError(failure), again);
        shown.setAttribute('role', 'alert');
        again.addEventListener('click', () => {
          if (state.epoch !== currentEpoch || !isCurrentChat() || pendingChats.has(targetChatId)) return;
          attempted.remove(); shown.remove(); send(text);
        });
        setStatus('Senden fehlgeschlagen.', true);
        return;
      }
      if (log.contains(sent)) {
        bubble('assistant', targetSlot, answer);
      } else {
        // Reopening replaced the optimistic turn. Read the committed transcript so
        // a turn already present in the new snapshot is displayed only once.
        try {
          const data = await loadSession(state.viewing.id, null, {signal: sessionRead?.controller.signal});
          if (state.epoch !== currentEpoch || !isCurrentChat()) return;
          if (data.chat_id !== targetChatId) throw new Error('Chat-Kennung nicht bestätigt.');
          renderMessages(data.messages);
        } catch (error) {
          if (state.epoch === currentEpoch && isCurrentChat()) {
            setStatus('Antwort empfangen. Verlauf konnte nicht aktualisiert werden: ' + error.message, true);
            refreshList();
          }
          return;
        }
      }
      setStatus('Antwort empfangen.');
      refreshList();
    } finally {
      pendingChats.delete(targetChatId);
      syncSendButton();
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    return send(input.value.trim());
  });
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); } });

  // ---- controls
  for (const button of document.querySelectorAll('[data-chat-source]'))
    button.addEventListener('click', () => {
      if (state.pendingSlotEpoch === state.epoch) startNewChat();
      state.slotFilter = null;
      state.source = button.dataset.chatSource;
      refreshList();
    });
  $('chat-problems').addEventListener('change', event => { state.problems = event.target.checked; refreshList(); });
  $('chat-history-search').addEventListener('submit', event => {
    event.preventDefault();
    state.historyQuery = searchInput.value.trim();
    refreshList();
  });
  searchInput.addEventListener('input', () => {
    if (!searchInput.value.trim() && state.historyQuery) {
      state.historyQuery = '';
      refreshList();
    }
  });
  clearSearch.addEventListener('click', () => {
    searchInput.value = '';
    searchInput.focus();
    state.historyQuery = '';
    refreshList();
  });
  more.addEventListener('click', () => { if (!state.listRequest) refreshList(false); });
  $('chat-new').addEventListener('click', () => startNewChat());
  modelSelect.addEventListener('change', () => {
    if (!modelChoice.hidden && modelOptions.includes(modelSelect.value)) startNewChat(modelSelect.value);
  });
  slotSelect.addEventListener('change', () => {
    hideModelChoices();
    cancelSessionRead();
    state.pendingSlotEpoch = ++state.epoch;
    state.slot = slotSelect.value;
    state.slotFilter = slotSelect.value;
    state.source = 'all';
    setComposer(false, 'Steckplatz wird geladen …');
    refreshList();
  });

  loadQuickPrompts();

  // ---- start: deep link first, then the remembered chat, otherwise a fresh one
  (async () => {
    const epoch = state.epoch;
    const firstPage = await refreshList();
    if (state.epoch !== epoch) return;
    if (params.resumeSession) { await openSession(params.resumeSession); return; }
    if (wanted && firstPage?.sessions?.length) { await openSession(firstPage.sessions[0].id); return; }
    if (!wanted) {
      const last = remembered();
      const row = last && firstPage?.sessions.find(r => r.chat_id === last && !r.archived);
      if (row) { await openSession(row.id); return; }
    }
    startNewChat();
  })();
}

// ---- voice dictation (unchanged behaviour)
function initVoice() {
  const input = $('chat-input'), voiceBtn = $('voice-dictate-btn'), statusEl = $('chat-status');
  let recognition = null, listening = false;
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRec) {
    recognition = new SpeechRec();
    recognition.continuous = false; recognition.interimResults = true;
    recognition.onresult = event => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) transcript += event.results[i][0].transcript;
      if (input && transcript) {
        input.value = transcript;
        input.dispatchEvent(new Event('input', {bubbles: true}));
      }
    };
    recognition.onend = () => { listening = false; voiceBtn?.setAttribute('aria-pressed', 'false'); if (statusEl) statusEl.textContent = 'Diktat beendet (ellmos-voice-io).'; };
  }
  voiceBtn?.addEventListener('click', () => {
    if (typeof window.bachDictateIntoElement === 'function') { window.bachDictateIntoElement(input, voiceBtn, statusEl); return; }
    if (!recognition) { if (statusEl) statusEl.textContent = 'voice-io: Lokaler Browser-Audio-Stream wird vorbereitet …'; return; }
    if (listening) { recognition.stop(); listening = false; voiceBtn.setAttribute('aria-pressed', 'false'); }
    else {
      recognition.lang = document.documentElement.lang || 'de-DE'; recognition.start(); listening = true;
      voiceBtn.setAttribute('aria-pressed', 'true'); if (statusEl) statusEl.textContent = 'Höre zu (voice-io aktiv) …';
    }
  });
}

initialize();
initVoice();

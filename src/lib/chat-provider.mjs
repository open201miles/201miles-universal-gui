const SCHEMA = 'mile201.chat-provider.v1';
export const chatProviderNames = Object.freeze({ollama: 'Ollama', lmstudio: 'LM Studio'});

const errorMessages = Object.freeze({
  chat_provider_set_by_start_command: 'Das Modell ist im Startbefehl von mile201 festgelegt und lässt sich hier nicht ändern.',
  chat_provider_not_reachable: 'Das Programm antwortet nicht mehr. Starte es und suche dann erneut.',
  chat_provider_model_unknown: 'Dieses Modell wird nicht mehr angeboten. Suche erneut und wähle ein anderes.',
  chat_provider_store_unavailable: 'Die Auswahl konnte nicht gespeichert werden.',
});

const isChoice = (value) => Object.hasOwn(chatProviderNames, value?.backend ?? '') && typeof value.model === 'string';

/** The host's answer, or null when it does not follow the contract. */
export function readChatProvider(payload) {
  if (payload?.schema !== SCHEMA || typeof payload.editable !== 'boolean' || typeof payload.available !== 'boolean'
    || !(payload.selected === null || isChoice(payload.selected))
    || !Array.isArray(payload.backends) || !payload.backends.every(backend => typeof backend?.reachable === 'boolean'
      && Array.isArray(backend.models) && backend.models.every(model => typeof model === 'string'))) return null;
  // A provider this GUI does not know yet is left out instead of breaking the page.
  return {...payload, backends: payload.backends.filter(({id}) => Object.hasOwn(chatProviderNames, id))};
}

export function describeChatProvider({selected, available, reason_code: reason, editable, backends}, english = false) {
  const offered = backends.some(({models}) => models.length > 0);
  if (!selected && english) {
    if (offered) return 'No model selected. Choose one so chat, roles and agents can respond.';
    return backends.some(({reachable}) => reachable)
      ? 'No model is loaded on this computer. Download one in Ollama or LM Studio and search again.'
      : 'Neither Ollama nor LM Studio is responding on the computer running mile201. You need one of them to get replies, but no cloud account. Install it from ollama.com or lmstudio.ai, download a model there and search again.';
  }
  if (!selected) {
    if (offered) return 'Noch kein Modell ausgewählt. Wähle eines aus, damit Chat, Rollen und Agenten antworten können.';
    return backends.some(({reachable}) => reachable)
      ? 'Auf diesem Rechner ist noch kein Modell geladen. Lade in Ollama oder LM Studio eines herunter und suche dann erneut.'
      : 'Weder Ollama noch LM Studio antwortet auf dem Rechner, auf dem mile201 läuft. Eines der beiden Programme brauchst du für Antworten, ein Cloud-Konto nicht. Installiere es von ollama.com oder lmstudio.ai, lade dort ein Modell und suche dann erneut.';
  }
  const name = chatProviderNames[selected.backend] + ' · ' + selected.model;
  if (english) {
    const fixed = editable ? '' : ' The mile201 startup command sets the model. You cannot change it here.';
    if (available) return name + ' is ready.' + fixed;
    if (reason === 'gui_chat_library_unavailable') return name + ' is selected, but the chat component is missing on this host.' + fixed;
    return name + ' is selected but currently unreachable. Start ' + chatProviderNames[selected.backend]
      + ' and check that the model is still available there.' + fixed;
  }
  const fixed = editable ? '' : ' Es ist im Startbefehl von mile201 festgelegt und lässt sich hier nicht ändern.';
  if (available) return name + ' ist bereit.' + fixed;
  if (reason === 'gui_chat_library_unavailable') return name + ' ist ausgewählt, aber die Chat-Komponente fehlt auf diesem Host.' + fixed;
  return name + ' ist ausgewählt, aber gerade nicht erreichbar. Starte ' + chatProviderNames[selected.backend]
    + ' und prüfe, ob das Modell dort noch vorhanden ist.' + fixed;
}

export function chatProviderErrorMessage(error) {
  if (Object.hasOwn(errorMessages, error?.code ?? '')) return errorMessages[error.code];
  if (error?.status === 401) return 'Prüfe deine Geräteanmeldung.';
  return 'Die Modellauswahl konnte nicht geladen oder geändert werden.';
}

async function result(response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error('chat provider request failed'), {status: response.status, code: payload?.detail});
  const state = readChatProvider(payload);
  if (!state) throw new Error('invalid chat provider response');
  return state;
}

export async function loadChatProvider(fetchImpl = fetch) {
  return result(await fetchImpl('/api/chat-provider', {cache: 'no-store', redirect: 'error'}));
}

export async function saveChatProvider({backend, model}, fetchImpl = fetch) {
  return result(await fetchImpl('/api/chat-provider', {
    method: 'PUT', redirect: 'error', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({backend, model}),
  }));
}

export async function clearChatProvider(fetchImpl = fetch) {
  return result(await fetchImpl('/api/chat-provider', {method: 'DELETE', redirect: 'error'}));
}

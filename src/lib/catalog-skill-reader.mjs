// Lazy skill full-text reader. A catalog path must resolve unambiguously to a
// library ID before its verified source can be read.
import {requestJson, loadSkill} from './capability-board-client.mjs';
import {resolveLibraryIds} from './catalog-views.mjs';

export const MAX_SOURCE_BYTES = 200000;
export const SKILL_ACCESS_REVOKED = 'skills:access-revoked';
const LIBRARY_URL = '/api/capabilities/skills/library';
const byteLength = text => new TextEncoder().encode(text).length;

export function isSkillLibraryAccessDenied(error) {
  return error?.failure?.state === 'auth' || error?.status === 401 || error?.status === 403;
}

export function createSkillReader({
  signal, fetcher = globalThis.fetch, clipboard = globalThis.navigator?.clipboard, onAccessDenied,
} = {}) {
  let rows = [];
  let resolution = null;
  let libraryPromise = null;
  const sources = new Map();
  let disposed = false;
  const inactive = () => ({state: 'error', message: 'Der Volltext muss neu geladen werden.'});

  function dispose() {
    disposed = true;
    rows = [];
    resolution = null;
    libraryPromise = null;
    sources.clear();
  }

  if (signal?.aborted) dispose();
  else signal?.addEventListener('abort', dispose, {once: true});

  function reportFailure(error) {
    if (!disposed && isSkillLibraryAccessDenied(error)) {
      dispose();
      onAccessDenied?.();
    }
  }

  function library() {
    if (!libraryPromise) {
      libraryPromise = requestJson(LIBRARY_URL, {signal, cache: 'no-store'}, fetcher).then(data => {
        if (!data || !Array.isArray(data.skills)) throw new Error('Die Skill-Bibliothek liefert keine lesbare Liste.');
        return new Set(data.skills.map(skill => skill?.id).filter(id => typeof id === 'string'));
      }).catch(error => {
        libraryPromise = null;
        reportFailure(error);
        throw error;
      });
    }
    return libraryPromise;
  }

  async function resolve(row) {
    if (disposed) return null;
    if (!resolution) {
      const libraryIds = await library();
      if (disposed) return null;
      resolution = resolveLibraryIds(rows, libraryIds);
    }
    return resolution.get(row.key) || {id: null, reason: 'Skill nicht im Katalog.'};
  }

  return {
    setRows(next) {
      if (disposed) return;
      rows = next;
      resolution = null;
    },
    async open(row) {
      let match;
      try { match = await resolve(row); }
      catch (error) { resolution = null; return {state: 'error', message: error.message}; }
      if (disposed || !match) return inactive();
      if (!match.id) return {state: 'disabled', reason: match.reason};
      if (!sources.has(match.id)) {
        sources.set(match.id, loadSkill(match.id, fetcher, signal).then(source => {
          if (byteLength(source.content) > MAX_SOURCE_BYTES) throw new Error('Der Volltext überschreitet ' + MAX_SOURCE_BYTES + ' Byte und wird nicht angezeigt.');
          return source;
        }).catch(error => {
          sources.delete(match.id);
          reportFailure(error);
          throw error;
        }));
      }
      try {
        const source = await sources.get(match.id);
        return disposed ? inactive() : {state: 'loaded', id: match.id, source};
      } catch (error) { return {state: 'error', id: match.id, message: error.message}; }
    },
    async libraryId(row) {
      try {
        const match = await resolve(row);
        return disposed ? null : match?.id ?? null;
      } catch { return null; }
    },
    async copy(value, label) {
      if (disposed) return {ok: false, message: inactive().message};
      if (!clipboard || typeof clipboard.writeText !== 'function') return {ok: false, message: 'Kopieren nicht möglich (keine Zwischenablage).'};
      try { await clipboard.writeText(value); return {ok: true, message: label + ' kopiert.'}; }
      catch { return {ok: false, message: 'Kopieren nicht möglich (Zwischenablage gesperrt).'}; }
    },
    async copyFullText(row) {
      const result = await this.open(row);
      if (result.state !== 'loaded') return {ok: false, message: result.reason || result.message};
      return this.copy(result.source.content, 'Volltext');
    },
    async copyLibraryId(row) {
      const id = await this.libraryId(row);
      return id ? this.copy(id, 'Bibliotheks-ID') : {ok: false, message: 'Keine eindeutige Bibliotheks-ID.'};
    },
    copyCatalogId(row) { return this.copy(row.id, 'Katalog-ID'); },
  };
}

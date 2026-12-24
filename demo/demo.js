/* Demo layer: recorded answers instead of a host, no writes, and all paths below the folder of the demo. */
(() => {
  const {base, pages} = window.mile201Demo;
  const clean = path => path.replace(/\/index\.html$/, '/').replace(/\.html$/, '').replace(/(.)\/$/, '$1');
  // The pages compare location.pathname with '/tasks' and the like. build.mjs points them here.
  window.mile201DemoPath = () => clean(location.pathname.slice(base.length) || '/');
  const inside = target => {
    const url = new URL(target, location.href);
    if (url.origin === location.origin && url.pathname !== base && !url.pathname.startsWith(base + '/')) url.pathname = base + url.pathname;
    return url;
  };
  const text = (de, en) => (/^de/i.test(document.documentElement.lang || '') ? de : en);
  function say(message) {
    let box = document.getElementById('mile201-demo-message');
    if (!box) {
      box = document.createElement('div');
      box.id = 'mile201-demo-message';
      box.setAttribute('role', 'status');
      document.body.append(box);
    }
    box.textContent = message;
    clearTimeout(say.timer);
    say.timer = setTimeout(() => box.remove(), 5000);
  }

  try {
    if (!localStorage.getItem('bach-lang')) {
      const wanted = (navigator.language || 'en').slice(0, 2).toLowerCase();
      localStorage.setItem('bach-lang', ['de', 'en', 'es', 'fr', 'pt', 'zh', 'ja', 'ru', 'ar', 'hi'].includes(wanted) ? wanted : 'en');
    }
  } catch { /* Storage is blocked: the page keeps its own default. */ }

  for (const name of ['pushState', 'replaceState']) {
    const original = history[name].bind(history);
    history[name] = (state, title, url) => original(state, title, url == null ? url : inside(url).href);
  }

  const realFetch = window.fetch.bind(window);
  const recorded = realFetch(base + '/demo-data.json').then(reply => reply.json());
  const reply = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  window.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== location.origin) return realFetch(input, options);
    if (!url.pathname.startsWith('/api/')) return realFetch(inside(url.href).href, options);
    const method = (options.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method !== 'GET') {
      say(text('Das ist eine Vorführung. Hier wird nichts gespeichert oder ausgeführt.', 'This is a demo. Nothing is saved or run here.'));
      return url.pathname === '/api/chat-control/chat' ? reply(502, {detail: 'gui_chat_model_failed'}) : reply(503, {detail: 'demo_read_only'});
    }
    const chat = url.searchParams.get('chat_id');
    if (url.pathname === '/api/chat-control/readiness') return reply(200, {ok: true, chat_id: chat, load_required: false,
      readiness_state: 'ready'});
    const answers = await recorded;
    // Pages may order or add parameters differently: only the chat must match.
    const found = answers[url.pathname + url.search] ?? (chat ? Object.entries(answers).find(([path]) => {
      const known = new URL(path, location.href);
      return known.pathname === url.pathname && known.searchParams.get('chat_id') === chat;
    })?.[1] : answers[url.pathname]);
    return found ? reply(found.status, found.body) : reply(404, {detail: 'demo_not_recorded'});
  };

  addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link || link.getAttribute('href').startsWith('#')) return;
    const url = inside(link.href);
    if (url.origin !== location.origin) return;
    if (!pages.includes(clean(url.pathname.slice(base.length) || '/'))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      say(text('Diese Seite gehört nicht zur Vorführung.', 'This page is not part of the demo.'));
    } else if (link.href !== url.href) link.href = url.href;
  }, true);

  addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('p');
    bar.id = 'mile201-demo-bar';
    const show = () => {
      bar.textContent = text('Vorführung mit erfundenen Daten. Knöpfe speichern nichts.', 'Demo with invented data. Buttons do not save anything.');
    };
    show();
    new MutationObserver(show).observe(document.documentElement, {attributes: true, attributeFilter: ['lang']});
    document.body.prepend(bar);
  });
})();

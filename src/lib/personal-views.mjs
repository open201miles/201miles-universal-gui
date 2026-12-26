import {bindConsumerDevice} from "./consumer-api-auth.mjs";
import {getWorkspace} from "./workspace-host.mjs";
import {pageIsUnconnected} from "./unconnected-pages.mjs";
import {pair} from "./workspace-copy.mjs";

const views = {
  contacts: {href: "/kontakte", path: "/api/personal/contacts", title: () => pair("Aktive Kontakte", "Active contacts")},
  subscriptions: {href: "/financial", path: "/api/personal/subscriptions", title: () => pair("Abos", "Subscriptions")},
};

function element(tag, label) {
  const node = document.createElement(tag);
  node.textContent = label;
  return node;
}

// Keep device-specific grants out of shared navigation and discard private rows on session changes.
async function withGrants(panel, mount) {
  const device = bindConsumerDevice();
  if (!device || !window.bachDeviceFetchInstalled || !panel) return;
  const lifetime = new AbortController();
  const options = {signal: lifetime.signal};
  let mounted = false;
  const restore = [...panel.childNodes];
  function clear() {
    lifetime.abort();
    if (!mounted) return;
    panel.replaceChildren(...restore);
    if (!restore.length) panel.hidden = true;
  }
  function current() {
    if (lifetime.signal.aborted) return false;
    if (panel.isConnected && device.current() && !document.getElementById("bach-device-login-needed")) return true;
    clear();
    return false;
  }
  window.addEventListener("pagehide", clear, options);
  window.addEventListener("pageshow", event => { if (event.persisted) clear(); }, options);
  window.addEventListener("storage", event => { if (device.affectedBy(event)) clear(); }, options);
  window.addEventListener("focus", current, options);
  document.addEventListener("visibilitychange", current, options);

  const {host, capabilities} = await getWorkspace();
  const granted = Object.values(views).filter(view =>
    pageIsUnconnected(view.href, host, capabilities) && Array.isArray(capabilities?.endpoints) &&
    capabilities.endpoints.some(row => row?.path === view.path && row.method === "GET" &&
      row.kind === "read" && row.auth === "device-bearer" && row.available === true));
  if (!current() || !granted.length) return clear();
  const show = mount(granted, current, options.signal);
  if (!show) return clear();
  mounted = true;
  window.addEventListener("bach-locale-change", () => { if (current()) show(); }, options);
  const timer = setInterval(current, 1000);
  options.signal.addEventListener("abort", () => clearInterval(timer), {once: true});
  show();
}

export function mountPersonalLinks() {
  const panel = document.getElementById("personal-links");
  return withGrants(panel, granted => () => {
    panel.setAttribute("aria-label", pair("Persönliche Listen", "Personal lists"));
    panel.replaceChildren(...granted.map(view => {
      const link = element("a", view.title());
      link.href = view.href;
      link.className = "btn btn-secondary";
      return link;
    }));
    panel.hidden = false;
  });
}

export function validPersonalPage(page, contacts, offset) {
  if (!Number.isSafeInteger(page?.total) || page.total < 0 || page.offset !== offset ||
      page.limit !== 25 || !Array.isArray(page.items) ||
      page.items.length !== Math.max(0, Math.min(25, page.total - offset)) ||
      page.next_offset !== (offset + 25 < page.total ? offset + 25 : null)) return false;
  const fields = contacts ? ["name", "organization", "phone", "email"] : ["name", "provider", "interval", "currency"];
  return page.items.every((item, index) => Number.isSafeInteger(item?.id) &&
    (!index || item.id > page.items[index - 1].id) &&
    fields.every(key => item[key] === null || typeof item[key] === "string") &&
    (contacts || ((item.amount === null || Number.isFinite(item.amount)) &&
      [null, "confirmed", "unconfirmed", "inactive"].includes(item.status))));
}

function entry(row, contacts) {
  const item = document.createElement("li");
  item.append(element("strong", row.name || pair("Ohne Namen", "Unnamed")));
  if (contacts) {
    for (const value of [row.organization, row.email, row.phone]) if (value) item.append(element("p", value));
  } else {
    if (row.provider) item.append(element("p", row.provider));
    const status = {
      confirmed: pair("Bestätigt", "Confirmed"),
      unconfirmed: pair("Unbestätigt", "Unconfirmed"),
      inactive: pair("Inaktiv", "Inactive"),
      null: pair("Status unbekannt", "Unknown status"),
    };
    item.append(element("p", status[row.status]));
    if (row.amount !== null) {
      const currency = row.currency || pair("Währung unbekannt", "Unknown currency");
      item.append(element("p", pair("Monatsbetrag: {0} · {1}", "Monthly amount: {0} · {1}", undefined, row.amount, currency)));
    }
    if (row.interval) item.append(element("p", pair("Zahlungsintervall: {0}", "Payment interval: {0}", undefined, row.interval)));
  }
  return item;
}

// Use the notice slot only. The shared editor and its background readers stay disconnected.
export function mountPersonalPage(kind, requestPage) {
  const view = views[kind];
  const contacts = kind === "contacts";
  const panel = document.querySelector('[data-unconnected="' + view.href + '"]');
  return withGrants(panel, (granted, current, signal) => {
    if (!granted.includes(view)) return;
    let page, error;
    async function load(offset) {
      if (!current()) return;
      page = error = null;
      show();
      try {
        const response = await requestPage(offset, AbortSignal.any([signal, AbortSignal.timeout(6000)]));
        if (response.headers.get("X-GUI-Auth-Mode") !== "device" ||
            response.headers.get("Cache-Control") !== "no-store") throw new Error();
        if (response.status === 200) {
          const data = await response.json();
          if (!validPersonalPage(data, contacts, offset)) throw new Error();
          page = data;
        } else error = response.status;
      } catch {
        error = -1;
      }
      if (current()) show();
    }
    function button(label, offset) {
      const node = element("button", label);
      node.className = "btn btn-secondary";
      node.type = "button";
      node.addEventListener("click", () => { if (panel.contains(node)) void load(offset); });
      return node;
    }
    function show() {
      const title = element("h1", view.title());
      title.id = "unconnected-title";
      const note = contacts
        ? pair("Lokale Kopie · Nur aktive Kontakte. Die Übersicht zählt auch inaktive Kontakte.", "Local snapshot · Active contacts only. The overview also counts inactive contacts.")
        : pair("Lokale Kopie · Unbestätigte Einträge können Einzelkäufe sein.", "Local snapshot · Unconfirmed entries may be one-time purchases.");
      const status = element("p", pair("Lädt …", "Loading…"));
      status.setAttribute("role", error ? "alert" : "status");
      panel.replaceChildren(title, element("p", note), status);
      if (error) {
        if ([401, 403, 404].includes(error)) {
          status.textContent = pair("Prüfe die Anmeldung und die Freigabe für dieses Gerät.", "Check sign-in and permission for this device.");
        } else {
          status.textContent = error === 503 ? pair("Die lokale Kopie ist nicht verfügbar.", "The local snapshot is unavailable.")
            : pair("Die Liste konnte nicht geladen werden.", "Could not load the list.");
          panel.append(button(pair("Erneut versuchen", "Try again"), 0));
        }
      } else if (page) {
        status.textContent = page.items.length
          ? pair("{0}–{1} von {2}", "{0}–{1} of {2}", undefined, page.offset + 1, page.offset + page.items.length, page.total)
          : pair("Keine Einträge auf dieser Seite.", "No entries on this page.");
        const list = document.createElement("ul");
        list.translate = false;
        list.style.overflowWrap = "anywhere";
        list.style.minWidth = "0";
        list.append(...page.items.map(row => entry(row, contacts)));
        panel.append(list);
        if (page.offset) panel.append(button(pair("Zurück", "Previous"), page.offset - page.limit));
        if (page.next_offset !== null) panel.append(button(pair("Weiter", "Next"), page.next_offset));
      }
    }
    void load(0);
    return show;
  });
}

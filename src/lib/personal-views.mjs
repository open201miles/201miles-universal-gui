import {bindConsumerDevice} from "./consumer-api-auth.mjs";
import {getWorkspace} from "./workspace-host.mjs";
import {pageIsUnconnected} from "./unconnected-pages.mjs";
import {pair} from "./workspace-copy.mjs";

const views = {
  finance: {href: "/financial", link: "/financial?view=finance", path: "/api/personal/finance", title: () => pair("Konten und Kredite", "Accounts and credit")},
  tax: {href: "/steuer", path: "/api/personal/tax", title: () => pair("Steuerjahre", "Tax years")},
  contacts: {href: "/kontakte", path: "/api/personal/contacts", title: () => pair("Aktive Kontakte", "Active contacts")},
  subscriptions: {href: "/financial", path: "/api/personal/subscriptions", title: () => pair("Abos", "Subscriptions")},
};

function element(tag, label) {
  const node = document.createElement(tag);
  node.textContent = label;
  return node;
}

function missingCheckNotice() {
  return element("p", pair(
    "Konten und Kredite sind gesperrt. Zum Prüfen der lokalen Kopie benötigt der Host Python ab 3.11 mit SQLite-Serialisierung.",
    "Accounts and credit are unavailable. To verify the local snapshot, the host needs Python 3.11 or later with SQLite serialization."));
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
  function endpoint(view) {
    if (!pageIsUnconnected(view.href, host, capabilities) || !Array.isArray(capabilities?.endpoints)) return;
    const matches = capabilities.endpoints.filter(row => row?.path === view.path && row.method === "GET");
    if (matches.length === 1 && matches[0].kind === "read" && matches[0].auth === "device-bearer") return matches[0];
  }
  const granted = Object.values(views).filter(view => endpoint(view)?.available === true);
  const finance = endpoint(views.finance);
  const missingCheck = finance?.available === false && finance.reason_code === "finance_snapshot_check_unavailable";
  const explain = missingCheck && (panel.id === "personal-links" || panel.dataset.unconnected === views.finance.href);
  if (!current() || (!granted.length && !explain)) return clear();
  const render = mount(granted, current, options.signal, explain);
  if (!render && !explain) return clear();
  function show() {
    if (render) render();
    else {
      const title = element("h1", views.finance.title());
      title.id = "unconnected-title";
      panel.replaceChildren(title);
    }
    if (explain && (!render || panel.id === "personal-links")) panel.append(missingCheckNotice());
  }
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
      link.href = view.link || view.href;
      link.className = "btn btn-secondary";
      return link;
    }));
    panel.hidden = false;
  });
}

function validPagination(page, offset) {
  if (!Number.isSafeInteger(page?.total) || page.total < 0 || page.offset !== offset ||
      page.limit !== 25 || !Array.isArray(page.items) ||
      page.items.length !== Math.max(0, Math.min(25, page.total - offset)) ||
      page.next_offset !== (offset + 25 < page.total ? offset + 25 : null)) return false;
  return true;
}

export function validPersonalPage(page, contacts, offset) {
  if (!validPagination(page, offset)) return false;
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

function summaryNote(view, page) {
  if (view === views.finance) {
    if (page && !page.accounts) return pair("Kontodaten fehlen. Die Währung der Raten ist unbekannt.", "Account data is unavailable. The currency of the payments is unknown.");
    if (page && !page.credits) return pair("Kreditdaten fehlen. Die Währung der Kontostände ist unbekannt.", "Credit data is unavailable. The currency of the balances is unknown.");
    return pair("Freigegebene lokale Kopie. Währung unbekannt. Die Nummerierung gilt nur für diese Kopie.", "Approved local snapshot. Currency unknown. Numbering applies only to this snapshot.");
  }
  return pair("Belege und Posten je Steuerjahr im freigegebenen Profil. Die Zahlen sagen nichts über die Absetzbarkeit aus.", "Documents and entries by tax year for the approved profile. These counts do not indicate deductibility.");
}

function validSummary(page, view) {
  const count = value => Number.isSafeInteger(value) && value >= 0;
  if (view === views.tax) {
    return typeof page.documents === "boolean" && typeof page.entries === "boolean" &&
      (page.documents || page.entries) && page.items.every((item, index) =>
        Number.isInteger(item?.year) && item.year >= 1000 && item.year <= 9999 &&
        (!index || item.year < page.items[index - 1].year) &&
        (page.documents ? count(item.documents) : item.documents === null) &&
        (page.entries ? count(item.entries) : item.entries === null));
  }
  const amount = value => value === null || Number.isFinite(value);
  return typeof page.accounts === "boolean" && typeof page.credits === "boolean" &&
    (page.accounts || page.credits) && page.items.every(item =>
      (item?.kind === "account" && page.accounts && amount(item.balance) &&
        (item.as_of === null || (typeof item.as_of === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.as_of)))) ||
      (item?.kind === "credit" && page.credits && amount(item.monthly_payment) &&
        [true, false, null].includes(item.active)));
}

function summaryEntry(row, view, position) {
  const item = document.createElement("li");
  const missing = pair("Nicht verfügbar", "Unavailable");
  if (view === views.tax) {
    item.append(element("strong", String(row.year)),
      element("p", pair("Belege: {0}", "Documents: {0}", undefined, row.documents ?? missing)),
      element("p", pair("Posten: {0}", "Entries: {0}", undefined, row.entries ?? missing)));
  } else if (row.kind === "account") {
    item.append(element("strong", pair("Konto · Eintrag {0}", "Account · Item {0}", undefined, position)),
      element("p", pair("Kontostand: {0}", "Balance: {0}", undefined, row.balance ?? missing)),
      element("p", pair("Stand: {0}", "As of: {0}", undefined, row.as_of ?? missing)));
  } else {
    const status = row.active === null ? pair("Status unbekannt", "Unknown status")
      : row.active ? pair("Aktiv", "Active") : pair("Inaktiv", "Inactive");
    item.append(element("strong", pair("Kredit · Eintrag {0}", "Credit · Item {0}", undefined, position)),
      element("p", status),
      element("p", pair("Monatsrate: {0}", "Monthly payment: {0}", undefined, row.monthly_payment ?? missing)));
  }
  return item;
}

// Use the notice slot only. The shared editor and its background readers stay disconnected.
export function mountPersonalPage(kind, requestPrimary, requestFinance) {
  const primary = views[kind];
  const panel = document.querySelector('[data-unconnected="' + primary.href + '"]');
  return withGrants(panel, (granted, current, signal, explain) => {
    const financial = primary === views.subscriptions;
    const wantsFinance = new URLSearchParams(location.search).get("view") === "finance";
    const view = financial && (wantsFinance || !granted.includes(primary)) ? views.finance : primary;
    const requestPage = view === views.finance ? requestFinance : requestPrimary;
    if (!granted.includes(view) || !requestPage) return;
    const contacts = view === views.contacts;
    const summary = view === views.finance || view === views.tax;
    const alternate = financial && granted.includes(primary) && granted.includes(views.finance)
      ? (view === primary ? views.finance : primary) : null;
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
          const valid = summary ? validPagination(data, offset) && validSummary(data, view)
            : validPersonalPage(data, contacts, offset);
          if (!valid) throw new Error();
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
      const note = summary ? summaryNote(view, page) : contacts
        ? pair("Lokale Kopie · Nur aktive Kontakte. Die Übersicht zählt auch inaktive Kontakte.", "Local snapshot · Active contacts only. The overview also counts inactive contacts.")
        : pair("Lokale Kopie · Unbestätigte Einträge können Einzelkäufe sein.", "Local snapshot · Unconfirmed entries may be one-time purchases.");
      const status = element("p", pair("Lädt …", "Loading…"));
      status.setAttribute("role", error ? "alert" : "status");
      panel.replaceChildren(title, element("p", note), status);
      if (explain) panel.append(missingCheckNotice());
      if (alternate) {
        const link = element("a", alternate.title());
        link.href = alternate.link || alternate.href;
        link.className = "btn btn-secondary";
        panel.append(link);
      }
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
        list.append(...page.items.map((row, index) => summary
          ? summaryEntry(row, view, page.offset + index + 1) : entry(row, contacts)));
        panel.append(list);
        if (page.offset) panel.append(button(pair("Zurück", "Previous"), page.offset - page.limit));
        if (page.next_offset !== null) panel.append(button(pair("Weiter", "Next"), page.next_offset));
      }
    }
    void load(0);
    return show;
  });
}

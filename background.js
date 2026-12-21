/*
 * yaFxyPxy - background script: routes every request through a proxy or
 * directly, by the rule sets in storage.local "config".
 */
"use strict";

let config = null;
let compiled = null;
let lastError = null;               /* { time, message } of the last proxy error */
const authTries = new Map();        /* requestId -> attempts with stored credentials */

/* Names of the two empty rule sets shown before the first save. */
const FIRST_RUN = [browser.i18n.getMessage("actionProxy"), browser.i18n.getMessage("actionDirect")];

function apply(raw) {
  config = YFP.normalizeConfig(raw, FIRST_RUN);
  compiled = YFP.compile(config);
  updateBadge();
}

/* A change that arrives before this first read already holds the newer config. */
const ready = browser.storage.local.get("config").then((r) => { if (!config) apply(r.config); });

browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.config) apply(changes.config.newValue);
});

/* ------------------------------------------------------------ routing */

function route(details) {
  return YFP.proxyInfo(compiled, YFP.decide(compiled, details.url).action);
}

browser.proxy.onRequest.addListener(
  (details) => (compiled ? route(details) : ready.then(() => route(details))),
  { urls: ["<all_urls>"] }
);

browser.proxy.onError.addListener((err) => {
  lastError = { time: Date.now(), message: String(err && err.message || err) };
  console.warn("yaFxyPxy: proxy error:", lastError.message);
});

/* ------------------------------------------- HTTP proxy authentication */

function credentialsFor(details) {
  if (!details.isProxy || !details.challenger) return {};
  const ch = details.challenger;
  const p = config.proxies.find((x) =>
    x.username && x.host.toLowerCase() === String(ch.host).toLowerCase() && x.port === ch.port);
  if (!p) return {};
  const n = (authTries.get(details.requestId) || 0) + 1;
  authTries.set(details.requestId, n);
  if (n > 1) {
    /* Stored credentials were rejected: let Firefox ask the user. */
    lastError = { time: Date.now(), message: "proxy " + p.name + ": credentials rejected" };
    return {};
  }
  return { authCredentials: { username: p.username, password: p.password } };
}

browser.webRequest.onAuthRequired.addListener(
  (details) => (config ? credentialsFor(details) : ready.then(() => credentialsFor(details))),
  { urls: ["<all_urls>"] },
  ["blocking"]
);

const forget = (details) => authTries.delete(details.requestId);
browser.webRequest.onCompleted.addListener(forget, { urls: ["<all_urls>"] });
browser.webRequest.onErrorOccurred.addListener(forget, { urls: ["<all_urls>"] });

/* -------------------------------------------------------------- badge */

/*
 * Mode in the toolbar title; per tab the badge shows the route of the page:
 * "P" (green) through the proxy, nothing for direct, "off" when everything
 * goes direct, "all" when everything goes through the proxy.
 */
function badgeFor(url) {
  if (config.mode === "direct") return { text: "off", color: "#666" };
  if (config.mode === "proxy") return { text: "all", color: "#c0392b" };
  if (!url) return { text: "", color: "#666" };
  return YFP.decide(compiled, url).action === "proxy"
    ? { text: "P", color: "#1e8449" } : { text: "", color: "#666" };
}

function badgeTab(tab) {
  const b = badgeFor(tab.url);
  browser.action.setBadgeText({ tabId: tab.id, text: b.text });
  browser.action.setBadgeBackgroundColor({ tabId: tab.id, color: b.color });
}

function updateBadge() {
  let title = browser.i18n.getMessage(config.mode === "direct" ? "modeDirect"
    : config.mode === "proxy" ? "modeProxy" : "modeRules");
  if (compiled.proxy) title += " [" + compiled.proxy.name + "]";
  browser.action.setTitle({ title: "yaFxyPxy - " + title });
  browser.tabs.query({}).then((tabs) => tabs.forEach(badgeTab));
}

browser.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === "loading") ready.then(() => badgeTab(tab));
});

/* ----------------------------------------------------------- messages */

browser.runtime.onMessage.addListener(async (msg) => {
  await ready;
  if (msg && msg.cmd === "evaluate") {
    const d = YFP.decide(compiled, msg.url);
    return Object.assign({ proxyName: compiled.proxy ? compiled.proxy.name : null }, d);
  }
  if (msg && msg.cmd === "status") return { lastError };
  if (msg && msg.cmd === "toggle-site") {
    const st = YFP.toggleSite(config, msg.url);
    if (!st) return { ok: false };
    const next = Object.assign({}, config, { siteToggles: st });
    await browser.storage.local.set({ config: next });
    apply(next);   /* do not wait for storage.onChanged: the popup asks again at once */
    return { ok: true };
  }
  return undefined;
});

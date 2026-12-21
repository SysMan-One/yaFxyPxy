/* yaFxyPxy - small helpers shared by the popup and the options page. */
"use strict";

const msg = (key, ...subs) => browser.i18n.getMessage(key, subs.map(String)) || key;

function localize(root) {
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = msg(el.dataset.i18n);
  for (const el of root.querySelectorAll("[data-i18n-title]")) el.title = msg(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll("[data-i18n-placeholder]")) el.placeholder = msg(el.dataset.i18nPlaceholder);
}

function el(tag, attrs, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

/* "via X - set “Y”, pattern Z" for a decision of YFP.decide. */
function describeDecision(d, proxyName) {
  const route = d.action === "proxy" ? msg("routeVia", proxyName || "?") : msg("routeDirect");
  const reason = {
    "rule": () => msg("reasonRule", d.set, d.pattern),
    "site": () => msg("reasonSite", d.site),
    "default": () => msg("reasonDefault"),
    "local": () => msg("reasonLocal"),
    "mode-direct": () => msg("reasonModeDirect"),
    "mode-proxy": () => msg("reasonModeProxy"),
    "no-host": () => msg("reasonNoHost"),
    "missing-proxy": () => msg("reasonMissingProxy")
  }[d.reason];
  return route + (reason ? " - " + reason() : "");
}

async function loadConfig() {
  const r = await browser.storage.local.get("config");
  return YFP.normalizeConfig(r.config, [msg("actionProxy"), msg("actionDirect")]);
}

function saveConfig(cfg) {
  return browser.storage.local.set({ config: YFP.normalizeConfig(cfg) });
}

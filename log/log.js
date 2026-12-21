/* yaFxyPxy - request log window: live list of routing decisions from the background. */
"use strict";

const $ = (id) => document.getElementById(id);
const tabId = Number(new URLSearchParams(location.search).get("tab")) || null;
const entries = new Map();          /* seq -> entry */
const rows = new Map();             /* seq -> <tr> */
let paused = false;
let queued = [];                    /* messages held while paused */

function reasonText(e) {
  switch (e.reason) {
    case "rule": return msg("reasonRule", e.set, e.pattern);
    case "site": return msg("reasonSite", e.site);
    case "default": return msg("reasonDefault");
    case "local": return msg("reasonLocal");
    case "mode-direct": return msg("reasonModeDirect");
    case "mode-proxy": return msg("reasonModeProxy");
    case "no-host": return msg("reasonNoHost");
    case "missing-proxy": return msg("reasonMissingProxy");
    default: return e.reason || "";
  }
}

function resultText(e) {
  /* Firefox's own requests often end unseen by webRequest: no "pending" mark for them */
  let s = e.error ? e.error : e.status !== undefined ? String(e.status) + (e.redirect ? " →" : "")
    : e.tab < 0 ? "" : "…";
  if (e.auth) s += " [" + msg("logProxyAuth") + (e.auth > 1 ? " ×" + e.auth : "") + "]";
  /* the proxy really used differs from the decision (failover to direct) */
  if (e.actual && (e.actual === "direct") !== (e.action === "direct")) s += " (" + e.actual + ")";
  return s;
}

function matches(e) {
  if (e.tab < 0 && !$("system").checked) return false;
  if (tabId && $("onlytab").checked && e.tab !== tabId) return false;
  const k = $("kind").value;
  if (k === "proxy" && e.action !== "proxy") return false;
  if (k === "direct" && e.action !== "direct") return false;
  if (k === "errors" && !e.error && !(e.status >= 400)) return false;
  const f = $("filter").value.trim().toLowerCase();
  if (f && ![e.url, e.via, e.set, e.pattern, e.site, e.error, e.type]
      .some((x) => x && String(x).toLowerCase().includes(f))) return false;
  return true;
}

function fill(tr, e) {
  const route = e.action === "proxy" ? (e.via || "?") : msg("routeDirect");
  tr.className = (e.action === "proxy" ? "proxy" : "direct") + (e.error || e.status >= 400 ? " bad" : "");
  tr.replaceChildren(
    el("td", { class: "time" }, new Date(e.t).toLocaleTimeString()),
    el("td", { class: "route" }, route),
    el("td", {}, e.method || ""),
    el("td", { class: "url", title: e.url }, e.url),
    el("td", {}, e.type || ""),
    el("td", { class: "result", title: resultText(e) }, resultText(e)),
    el("td", { class: "reason" }, reasonText(e)));
  tr.hidden = !matches(e);
}

function add(e) {
  entries.set(e.seq, e);
  const tr = el("tr");
  fill(tr, e);
  rows.set(e.seq, tr);
  $("rows").prepend(tr);                 /* newest on top */
}

function update(e) {
  entries.set(e.seq, e);
  const tr = rows.get(e.seq);
  if (tr) fill(tr, e);
}

/* drop the oldest rows beyond the background's limit */
function trim(max) {
  while (entries.size > max) {
    const seq = entries.keys().next().value;
    entries.delete(seq);
    rows.get(seq).remove();
    rows.delete(seq);
  }
}

let max = 1000;
function counts() {
  const shown = [...rows.values()].filter((r) => !r.hidden).length;
  $("count").textContent = msg("logShown", shown, entries.size);
  $("empty").hidden = shown > 0;
  $("empty").textContent = entries.size ? msg("logAllHidden", entries.size) : msg("logEmpty");
}

function handle(m) {
  if (m.init) {
    max = m.max;
    $("hint").textContent = msg("logHint", max);
    m.init.forEach(add);
  } else if (m.add) {
    add(m.add);
    trim(max);
  } else if (m.upd) {
    update(m.upd);
  } else if (m.cleared) {
    entries.clear(); rows.clear(); $("rows").replaceChildren();
  }
  counts();
}

function refilter() {
  for (const [seq, tr] of rows) tr.hidden = !matches(entries.get(seq));
  counts();
}

localize(document);
if (tabId) {
  $("tabbox").hidden = false;
  $("tablabel").textContent = msg("logOnlyTab", tabId);
}

const port = browser.runtime.connect({ name: "log" });
port.onMessage.addListener((m) => {
  if (paused && !m.init) queued.push(m); else handle(m);
});

$("filter").addEventListener("input", refilter);
$("kind").addEventListener("change", refilter);
$("onlytab").addEventListener("change", refilter);
$("system").addEventListener("change", refilter);
$("pause").addEventListener("click", () => {
  paused = !paused;
  $("pause").textContent = msg(paused ? "logResume" : "logPause");
  if (!paused) { queued.forEach(handle); queued = []; }
});
$("clear").addEventListener("click", () => { queued = []; port.postMessage({ cmd: "clear" }); });

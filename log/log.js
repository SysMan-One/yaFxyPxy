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

/* the columns: id, header text, default width in px (0 = takes the free room) */
const COLS = [
  { id: "time", label: () => msg("logTime"), w: 100 },
  { id: "route", label: () => msg("logRoute"), w: 190 },
  { id: "method", label: () => msg("logMethod"), w: 60 },
  { id: "url", label: () => "URL", w: 0 },
  { id: "type", label: () => msg("logType"), w: 95 },
  { id: "result", label: () => msg("logResult"), w: 210 },
  { id: "reason", label: () => msg("logReason"), w: 230 }
];
const MIN_W = 30;
let order = COLS.map((c) => c.id);
let widths = {};                    /* id -> px set by the user; absent = default */

function errorTip(code) {
  const i = YFE.lookup(code);
  return i ? code + "\n" + msg(i.key) + "\n(" + msg("errWho_" + i.who) + ")" : "";
}

function cell(id, e, route) {
  switch (id) {
    case "time": return el("td", { class: "time" }, new Date(e.t).toLocaleTimeString());
    case "route": return el("td", { class: "route" }, route);
    case "method": return el("td", {}, e.method || "");
    case "url": return el("td", { class: "url", title: e.url }, e.url);
    case "type": return el("td", {}, e.type || "");
    case "result": {
      const text = resultText(e);
      return el("td", { class: "result", title: (e.error && errorTip(e.error)) || text }, text);
    }
    default: return el("td", { class: "reason" }, reasonText(e));
  }
}

function fill(tr, e) {
  const route = e.action === "proxy" ? (e.via || "?") : msg("routeDirect");
  tr.className = (e.action === "proxy" ? "proxy" : "direct") + (e.error || e.status >= 400 ? " bad" : "");
  tr.replaceChildren(...order.map((id) => cell(id, e, route)));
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

/* ---- columns: widths on <col> (a resize step touches no cell), order, persistence ---- */
const colEl = {};                   /* id -> <col> */
const thEl = {};                    /* id -> <th> */
const colDef = (id) => COLS.find((c) => c.id === id);
let colSaveTimer = null;

function colSave() {
  clearTimeout(colSaveTimer);
  colSaveTimer = setTimeout(() => {
    browser.storage.local.set({ logCols: { order, widths } }).catch(() => {});
  }, 300);
}

/* sets <col> widths; the table is as wide as its columns, at least as wide as the window */
function applyWidths() {
  let sum = 0, flex = false;
  for (const id of order) {
    const w = widths[id] || colDef(id).w;
    colEl[id].style.width = w ? w + "px" : "";
    if (w) sum += w; else { flex = true; sum += 200; }
  }
  $("filler").style.width = flex ? "0" : "";
  $("grid").style.minWidth = sum + "px";
}

function moveCol(id, to) {              /* to: index in the order without id */
  const rest = order.filter((x) => x !== id);
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id);
  if (rest.join() === order.join()) return;
  order = rest;
  buildHead();
  for (const [seq, tr] of rows) fill(tr, entries.get(seq));
  colSave();
}

function fitCol(id) {
  const i = order.indexOf(id);
  let w = thEl[id].firstChild.getBoundingClientRect().width + 18;
  for (const tr of $("rows").children)
    if (!tr.hidden) { const c = tr.children[i]; if (c) w = Math.max(w, c.scrollWidth + 14); }
  widths[id] = Math.min(1500, Math.max(MIN_W, Math.ceil(w)));
  applyWidths(); colSave();
}

function startResize(id, ev) {
  ev.preventDefault();
  const grip = ev.currentTarget;
  const x0 = ev.clientX, w0 = thEl[id].getBoundingClientRect().width;
  try { grip.setPointerCapture(ev.pointerId); } catch (e) { /* a synthetic pointer: no capture */ }
  grip.classList.add("on");
  resizing = true;
  const move = (m) => {
    widths[id] = Math.max(MIN_W, Math.round(w0 + m.clientX - x0));
    applyWidths();
  };
  const up = () => {
    grip.removeEventListener("pointermove", move);
    grip.removeEventListener("pointerup", up);
    grip.removeEventListener("pointercancel", up);
    grip.classList.remove("on");
    resizing = false;
    colSave();
  };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", up);
  grip.addEventListener("pointercancel", up);
}
let resizing = false;
let dragId = null;

function dropIndex(th, ev) {            /* index in the order (without the dragged one) for a drop on th */
  const rect = th.getBoundingClientRect();
  const after = ev.clientX > rect.left + rect.width / 2;
  const rest = order.filter((x) => x !== dragId);
  return { after, to: rest.indexOf(th.dataset.col) + (after ? 1 : 0) };
}

function clearDrop() {
  for (const t of Object.values(thEl)) t.classList.remove("drop-before", "drop-after", "dragging");
}

function buildHead() {
  const cols = $("cols"), head = $("head");
  cols.replaceChildren(); head.replaceChildren();
  for (const id of order) {
    const c = colEl[id] = el("col");
    const grip = el("span", { class: "grip" });
    const th = thEl[id] = el("th", { draggable: true, tabindex: "0", title: msg("logColTip") },
      el("span", {}, colDef(id).label()), grip);
    th.dataset.col = id;
    th.firstChild.style.pointerEvents = "none";
    grip.addEventListener("pointerdown", (ev) => startResize(id, ev));
    grip.addEventListener("dblclick", () => fitCol(id));
    th.addEventListener("dragstart", (ev) => {
      if (resizing) { ev.preventDefault(); return; }
      dragId = id; th.classList.add("dragging");
      ev.dataTransfer.setData("text/plain", id); ev.dataTransfer.effectAllowed = "move";
    });
    th.addEventListener("dragover", (ev) => {
      if (!dragId) return;
      ev.preventDefault();
      const d = dropIndex(th, ev);
      for (const t of Object.values(thEl)) t.classList.remove("drop-before", "drop-after");
      if (id !== dragId) th.classList.add(d.after ? "drop-after" : "drop-before");
    });
    th.addEventListener("drop", (ev) => {
      if (!dragId) return;
      ev.preventDefault();
      const d = id === dragId ? null : dropIndex(th, ev);
      const moving = dragId;
      dragId = null; clearDrop();
      if (d) moveCol(moving, d.to);
    });
    th.addEventListener("dragend", () => { dragId = null; clearDrop(); });
    th.addEventListener("keydown", (ev) => {
      if (!ev.altKey || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight")) return;
      ev.preventDefault();
      const i = order.indexOf(id);
      moveCol(id, i + (ev.key === "ArrowLeft" ? -1 : 1));
      thEl[id].focus();
    });
    cols.append(c); head.append(th);
  }
  cols.append(el("col", { id: "filler" }));
  head.append(el("th", { class: "filler" }));
  applyWidths();
}

/* a stored layout is trusted only as far as it is a permutation of the known ids and sane numbers */
function loadCols(v) {
  const ids = COLS.map((c) => c.id);
  if (v && Array.isArray(v.order) && v.order.length === ids.length
      && ids.every((i) => v.order.includes(i))) order = v.order.slice();
  if (v && v.widths && typeof v.widths === "object")
    for (const id of ids) {
      const w = Number(v.widths[id]);
      if (w >= MIN_W && w <= 5000) widths[id] = Math.round(w);
    }
}

$("resetcols").addEventListener("click", () => {
  order = COLS.map((c) => c.id); widths = {};
  buildHead();
  for (const [seq, tr] of rows) fill(tr, entries.get(seq));
  browser.storage.local.remove("logCols").catch(() => {});
});

/* ---- this window's size and place, restored by the popup that opens it ---- */
let geoTimer = null, lastGeo = "";
async function geoSave() {
  try {
    const w = await browser.windows.getCurrent();
    if (w.state && w.state !== "normal") return;
    const g = { left: w.left, top: w.top, width: w.width, height: w.height };
    const k = JSON.stringify(g);
    if (k !== lastGeo) { lastGeo = k; await browser.storage.local.set({ logWindow: g }); }
  } catch (e) { /* not worth a message */ }
}
window.addEventListener("resize", () => { clearTimeout(geoTimer); geoTimer = setTimeout(geoSave, 400); });
setInterval(geoSave, 2000);             /* a move raises no event */

localize(document);
if (tabId) {
  $("tabbox").hidden = false;
  $("tablabel").textContent = msg("logOnlyTab", tabId);
}

buildHead();
browser.storage.local.get("logCols").then((r) => { loadCols(r.logCols); buildHead();
  for (const [seq, tr] of rows) fill(tr, entries.get(seq)); }).catch(() => {});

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

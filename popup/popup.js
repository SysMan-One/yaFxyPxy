/* yaFxyPxy - toolbar popup: the per-site button, active proxy, mode. */
"use strict";

const $ = (id) => document.getElementById(id);
let cfg, tab;

async function render() {
  cfg = await loadConfig();
  const url = tab && tab.url;
  const site = url && /^(https?|wss?|ftp):/.test(url) ? YFP.suggestPattern(url) : "";

  /* active proxy and mode */
  const ps = $("proxy");
  ps.replaceChildren(...(cfg.proxies.length
    ? cfg.proxies.map((p) => el("option", { value: p.id }, p.name + " (" + p.type + " " + p.host + ":" + p.port + ")"))
    : [el("option", { value: "" }, msg("noProxies"))]));
  ps.value = cfg.activeProxy;
  ps.disabled = !cfg.proxies.length;
  $("mode").value = cfg.mode;

  $("site").hidden = !site;
  $("nosite").hidden = !!site;
  $("addbox").hidden = !site;
  if (site) {
    const d = await browser.runtime.sendMessage({ cmd: "evaluate", url });
    const on = d.action === "proxy";
    $("host").textContent = site;
    const t = $("toggle");
    t.textContent = msg(on ? "popupViaProxy" : "popupDirectNow");
    t.classList.toggle("on", on);
    /* nothing to switch to without a proxy, or when the mode overrides everything */
    t.disabled = cfg.mode !== "rules" || (!on && !cfg.proxies.length);
    $("hint").textContent = !cfg.proxies.length ? msg("popupNoProxyYet")
      : cfg.mode === "rules" ? msg("popupToggleHint", site) : "";
    $("route").textContent = describeDecision(d, d.proxyName);
    $("reset").hidden = !(d.reason === "site" && d.site === site);

    if (!$("pattern").value) $("pattern").value = site;
    const tg = $("target");
    tg.replaceChildren(
      ...cfg.ruleSets.map((r) => el("option", { value: r.id },
        r.name + " → " + msg(r.action === "proxy" ? "actionProxy" : "actionDirect"))),
      el("option", { value: "new:proxy" }, msg("popupNewSet") + " " + msg("actionProxy")),
      el("option", { value: "new:direct" }, msg("popupNewSet") + " " + msg("actionDirect")));
  }

  const st = await browser.runtime.sendMessage({ cmd: "status" });
  $("error").hidden = !st.lastError;
  if (st.lastError)
    $("error").textContent = msg("popupLastError") + " (" +
      new Date(st.lastError.time).toLocaleTimeString() + "): " + st.lastError.message;
}

function changed() {
  $("reload").hidden = false;
  return render();
}

$("toggle").addEventListener("click", async () => {
  await browser.runtime.sendMessage({ cmd: "toggle-site", url: tab.url });
  changed();
});

$("reset").addEventListener("click", async (e) => {
  e.preventDefault();
  const site = YFP.suggestPattern(tab.url);
  delete cfg.siteToggles[site];
  await saveConfig(cfg);
  changed();
});

$("reload").addEventListener("click", (e) => {
  e.preventDefault();
  browser.tabs.reload(tab.id);
  window.close();
});

$("proxy").addEventListener("change", async () => {
  cfg.activeProxy = $("proxy").value;
  await saveConfig(cfg);
  changed();
});

$("mode").addEventListener("change", async () => {
  cfg.mode = $("mode").value;
  await saveConfig(cfg);
  changed();
});

$("add").addEventListener("click", async () => {
  const line = $("pattern").value.trim();
  const m = YFP.compileLine(line);
  if (!m || m.error) { $("added").textContent = m ? m.error : ""; return; }
  const target = $("target").value;
  let rs;
  if (target.startsWith("new:")) {
    const action = target.slice(4);
    rs = { id: YFP.uid(), name: msg(action === "proxy" ? "actionProxy" : "actionDirect"),
           enabled: true, action, patterns: "" };
    cfg.ruleSets.push(rs);
  } else {
    rs = cfg.ruleSets.find((r) => r.id === target);
  }
  rs.patterns = (rs.patterns.replace(/\s+$/, "") + "\n" + line).replace(/^\n/, "") + "\n";
  await saveConfig(cfg);
  $("added").textContent = msg("popupAdded", rs.name);
  changed();
});

/* the log window comes back with the size and place it was left with (stored by log.js) */
$("openlog").addEventListener("click", async (e) => {
  e.preventDefault();
  const o = { type: "popup", width: 1100, height: 600,
    url: browser.runtime.getURL("log/log.html") + (tab && tab.id >= 0 ? "?tab=" + tab.id : "") };
  try {
    const g = (await browser.storage.local.get("logWindow")).logWindow;
    const ok = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
    if (g && ok(g.width, 320, 10000) && ok(g.height, 200, 10000)) { o.width = g.width; o.height = g.height; }
    if (g && ok(g.left, -10000, 10000) && ok(g.top, -10000, 10000)) { o.left = g.left; o.top = g.top; }
  } catch (err) { /* defaults */ }
  browser.windows.create(o);
  window.close();
});

$("settings").addEventListener("click", (e) => {
  e.preventDefault();
  browser.runtime.openOptionsPage();
  window.close();
});

localize(document);
browser.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
  tab = tabs[0];
  render();
});

/* yaFxyPxy - options page: proxies, per-site switches, rule sets, backup. */
"use strict";

const $ = (id) => document.getElementById(id);
let cfg;            /* working copy, saved by the Save button */
let dirty = false;

function setDirty(d) {
  dirty = d;
  $("state").textContent = d ? msg("optUnsaved") : "";
  $("save").disabled = !d;
  $("revert").disabled = !d;
  runTest();
}

function touch() { setDirty(true); }

/* An input bound to obj[key]; numbers and checkboxes converted. */
function bound(obj, key, attrs, onchange) {
  const type = (attrs && attrs.type) || "text";
  const e = el("input", Object.assign({ type }, attrs));
  if (type === "checkbox") e.checked = !!obj[key]; else e.value = obj[key];
  e.addEventListener(type === "checkbox" ? "change" : "input", () => {
    obj[key] = type === "checkbox" ? e.checked : type === "number" ? parseInt(e.value, 10) || 0 : e.value;
    touch();
    if (onchange) onchange();
  });
  return e;
}

function select(obj, key, options, onchange) {
  const s = el("select", {}, ...options.map(([v, t]) => el("option", { value: v }, t)));
  s.value = obj[key];
  s.addEventListener("change", () => { obj[key] = s.value; touch(); if (onchange) onchange(); });
  return s;
}

function moveItem(list, i, d) {
  const j = i + d;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  touch();
  render();
}

/* ----------------------------------------------------------- proxies */

function renderProxies() {
  $("proxies").replaceChildren(...cfg.proxies.map((p, i) => {
    const bad = el("span", { class: "error" });
    const check = () => { bad.textContent = p.host && p.port ? "" : msg("optBadProxy"); };
    check();
    const active = el("input", { type: "radio", name: "active", checked: cfg.activeProxy === p.id,
      onchange: () => { cfg.activeProxy = p.id; touch(); } });
    const dns = el("label", { class: "check" }, bound(p, "proxyDNS", { type: "checkbox" }), " ", msg("optProxyDNS"));
    const showDns = () => { dns.hidden = !p.type.startsWith("socks"); };
    showDns();
    return el("div", { class: "card" + (cfg.activeProxy === p.id ? " active" : "") },
      el("div", { class: "row" },
        el("label", { class: "check", title: msg("optActiveProxy") }, active, " ", msg("optUse")),
        bound(p, "name", { placeholder: msg("optName"), class: "name" }),
        select(p, "type", [["socks", "SOCKS5"], ["socks4", "SOCKS4"], ["http", "HTTP"], ["https", "HTTPS"]], showDns),
        bound(p, "host", { placeholder: msg("optHost"), class: "host", spellcheck: "false" }, check),
        bound(p, "port", { type: "number", min: "1", max: "65535", placeholder: msg("optPort"), class: "port" }, check),
        el("span", { class: "grow" }),
        el("button", { onclick: () => moveItem(cfg.proxies, i, -1), title: msg("optUp") }, "↑"),
        el("button", { onclick: () => moveItem(cfg.proxies, i, 1), title: msg("optDown") }, "↓"),
        el("button", { onclick: () => { cfg.proxies.splice(i, 1); fixActive(); touch(); render(); } }, msg("optDelete"))),
      el("div", { class: "row" },
        bound(p, "username", { placeholder: msg("optUser"), autocomplete: "off" }),
        bound(p, "password", { type: "password", placeholder: msg("optPassword"), autocomplete: "new-password" }),
        dns,
        el("label", { class: "check" }, bound(p, "fallbackDirect", { type: "checkbox" }), " ", msg("optFallbackDirect")),
        bad));
  }));
}

function fixActive() {
  if (!cfg.proxies.some((p) => p.id === cfg.activeProxy))
    cfg.activeProxy = cfg.proxies.length ? cfg.proxies[0].id : "";
}

/* ------------------------------------------------- per-site switches */

function renderSites() {
  const hosts = Object.keys(cfg.siteToggles).sort();
  if (!hosts.length) { $("sites").replaceChildren(el("span", { class: "hint" }, msg("optNoSiteToggles"))); return; }
  $("sites").replaceChildren(...hosts.map((h) => el("div", { class: "row site" },
    el("span", { class: "sitehost" }, h),
    select(cfg.siteToggles, h, [["proxy", msg("actionProxy")], ["direct", msg("actionDirect")]]),
    el("button", { onclick: () => { delete cfg.siteToggles[h]; touch(); render(); } }, msg("optDelete")))));
}

/* --------------------------------------------------------- rule sets */

function renderSets() {
  $("sets").replaceChildren(...cfg.ruleSets.map((r, i) => {
    const info = el("div", { class: "hint" });
    const ta = el("textarea", { rows: "6", spellcheck: "false" });
    ta.value = r.patterns;
    const check = () => {
      const c = YFP.compileRuleSet(r);
      info.replaceChildren(msg("optPatternsCount", c.count),
        ...c.errors.map((e) => el("div", { class: "error" }, e.line + ": " + e.text + " - " + e.msg)));
    };
    ta.addEventListener("input", () => { r.patterns = ta.value; touch(); check(); });
    check();
    return el("div", { class: "card" + (r.enabled ? "" : " disabled") },
      el("div", { class: "row" },
        el("label", { class: "check" }, bound(r, "enabled", { type: "checkbox" }, () => render()), " ", msg("optEnabled")),
        bound(r, "name", { placeholder: msg("optName"), class: "name" }),
        el("span", {}, msg("optAction")),
        select(r, "action", [["proxy", msg("actionProxy")], ["direct", msg("actionDirect")]]),
        el("span", { class: "grow" }),
        el("button", { onclick: () => moveItem(cfg.ruleSets, i, -1), title: msg("optUp") }, "↑"),
        el("button", { onclick: () => moveItem(cfg.ruleSets, i, 1), title: msg("optDown") }, "↓"),
        el("button", { onclick: () => { cfg.ruleSets.splice(i, 1); touch(); render(); } }, msg("optDelete"))),
      ta, info);
  }));
}

/* ---------------------------------------------------------- the rest */

function render() {
  $("mode").value = cfg.mode;
  $("defaultAction").value = cfg.defaultAction;
  $("bypassLocal").checked = cfg.bypassLocal;
  renderProxies();
  renderSites();
  renderSets();
  runTest();
}

function runTest() {
  const url = $("testUrl").value.trim();
  if (!url || !cfg) { $("testOut").textContent = ""; return; }
  const c = YFP.compile(YFP.normalizeConfig(cfg));
  $("testOut").textContent = describeDecision(YFP.decide(c, url), c.proxy && c.proxy.name);
}

async function reload() {
  cfg = await loadConfig();
  render();
  setDirty(false);
}

$("mode").addEventListener("change", () => { cfg.mode = $("mode").value; touch(); });
$("defaultAction").addEventListener("change", () => { cfg.defaultAction = $("defaultAction").value; touch(); });
$("bypassLocal").addEventListener("change", () => { cfg.bypassLocal = $("bypassLocal").checked; touch(); });
$("testUrl").addEventListener("input", runTest);

$("addProxy").addEventListener("click", () => {
  cfg.proxies.push({ id: YFP.uid(), name: "BroProxy", type: "socks", host: "", port: 3128,
                     username: "", password: "", proxyDNS: true, fallbackDirect: false });
  fixActive();
  touch();
  render();
});

$("addSet").addEventListener("click", () => {
  cfg.ruleSets.push({ id: YFP.uid(), name: "", enabled: true, action: "proxy", patterns: "" });
  touch();
  render();
});

$("save").addEventListener("click", async () => {
  await saveConfig(cfg);
  await reload();
  $("state").textContent = msg("optSaved");
});

$("revert").addEventListener("click", reload);

/* storage changed elsewhere (the popup): take it unless we have edits */
browser.storage.onChanged.addListener((ch, area) => {
  if (area === "local" && ch.config && !dirty) reload();
});

window.addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });

$("export").addEventListener("click", () => {
  const out = YFP.normalizeConfig(cfg);
  if (!$("exportPw").checked) out.proxies.forEach((p) => { p.password = ""; });
  const blob = new Blob([JSON.stringify(out, null, 2) + "\n"], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: "yafxypxy-settings.json" });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
});

$("import").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", async () => {
  const f = $("importFile").files[0];
  $("importFile").value = "";
  if (!f) return;
  try {
    const raw = JSON.parse(await f.text());
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("not a settings object");
    cfg = YFP.normalizeConfig(raw);
    render();
    touch();
    $("backupOut").textContent = msg("optImportDone");
  } catch (e) {
    $("backupOut").textContent = msg("optImportFailed", e.message);
  }
});

/* host permission: Firefox may leave <all_urls> ungranted for MV3 */
const ALL = { origins: ["<all_urls>"] };
async function checkPerm() {
  $("perm").hidden = await browser.permissions.contains(ALL);
}
$("grant").addEventListener("click", async () => {
  await browser.permissions.request(ALL);
  checkPerm();
});

localize(document);
checkPerm();
reload();

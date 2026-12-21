/*
 * yaFxyPxy - configuration model, pattern compiler and routing decision.
 *
 * Shared by the background script, the options page (live "test URL") and the
 * tests.  No browser APIs here: plain functions over plain objects.
 *
 * Pattern syntax (one per line inside a rule set):
 *   example.com          the domain and all its subdomains
 *   .example.com         the same
 *   *.example.com        wildcard over the host name (* = any run, ? = one char);
 *                        does NOT match example.com itself
 *   10.0.0.0/8, fd00::/8 CIDR, matches hosts given as IP literals
 *   192.168.1.10         one IP address
 *   https://host/path    a pasted URL is reduced to its host (domain rule)
 *   !pattern             exception: the set does not match if this matches
 *   # text               comment
 */
"use strict";

var YFP = (() => {
  const PROXY_TYPES = ["http", "https", "socks", "socks4"];
  const MODES = ["rules", "direct", "proxy"];
  const ACTIONS = ["proxy", "direct"];

  const DEFAULT_CONFIG = Object.freeze({
    version: 1,
    mode: "rules",          /* rules | direct (everything) | proxy (everything) */
    activeProxy: "",        /* id of the one proxy in use; rules say only proxy/direct */
    defaultAction: "direct",/* proxy | direct, when no rule set matches */
    bypassLocal: true,      /* localhost, private networks, *.local, single-label hosts */
    proxies: [],
    siteToggles: {},        /* host -> proxy | direct: the per-site button, beats rule sets */
    ruleSets: []
  });

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /* ---------------------------------------------------------------- IP */

  function parseIPv4(s) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
    if (!m) return null;
    const b = m.slice(1).map(Number);
    return b.some((x) => x > 255) ? null : b;
  }

  function parseIPv6(s) {
    s = s.replace(/%.*$/, "");
    if (s.indexOf(":") < 0 || !/^[0-9a-f:.]+$/i.test(s)) return null;
    let tail4 = null;
    const lastColon = s.lastIndexOf(":");
    if (s.indexOf(".", lastColon) >= 0) {
      tail4 = parseIPv4(s.slice(lastColon + 1));
      if (!tail4) return null;
      s = s.slice(0, lastColon + 1) + "0:0";
    }
    const parts = s.split("::");
    if (parts.length > 2) return null;
    const head = parts[0] ? parts[0].split(":") : [];
    let words;
    if (parts.length === 1) {
      if (head.length !== 8) return null;
      words = head;
    } else {
      const tail = parts[1] ? parts[1].split(":") : [];
      const fill = 8 - head.length - tail.length;
      if (fill < 1) return null;
      words = head.concat(new Array(fill).fill("0"), tail);
    }
    const bytes = [];
    for (const w of words) {
      if (!/^[0-9a-f]{1,4}$/i.test(w)) return null;
      const n = parseInt(w, 16);
      bytes.push(n >> 8, n & 255);
    }
    if (tail4) bytes.splice(12, 4, ...tail4);
    return bytes;
  }

  function parseIP(s) {
    const v4 = parseIPv4(s);
    if (v4) return { v: 4, bytes: v4 };
    const v6 = parseIPv6(s);
    if (v6) return { v: 6, bytes: v6 };
    return null;
  }

  function parseCIDR(s) {
    const m = /^([^/]+)\/(\d{1,3})$/.exec(s);
    if (!m) return null;
    const ip = parseIP(m[1]);
    if (!ip) return null;
    const bits = Number(m[2]);
    if (bits > ip.bytes.length * 8) return null;
    return { v: ip.v, bytes: ip.bytes, bits };
  }

  function inCIDR(ip, c) {
    if (!ip || ip.v !== c.v) return false;
    let bits = c.bits;
    for (let i = 0; bits > 0; i++, bits -= 8) {
      const mask = bits >= 8 ? 0xff : (0xff << (8 - bits)) & 0xff;
      if ((ip.bytes[i] & mask) !== (c.bytes[i] & mask)) return false;
    }
    return true;
  }

  const LOCAL_CIDRS = [
    "127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16",
    "169.254.0.0/16", "100.64.0.0/10", "::1/128", "fc00::/7", "fe80::/10"
  ].map(parseCIDR);

  function isLocalHost(host, ip) {
    if (ip) return LOCAL_CIDRS.some((c) => inCIDR(ip, c));
    if (host === "localhost" || host.endsWith(".localhost")) return true;
    if (host.endsWith(".local")) return true;
    return host.indexOf(".") < 0;   /* single-label intranet name */
  }

  /* ------------------------------------------------------------ patterns */

  function normHost(h) {
    h = String(h || "").toLowerCase();
    if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
    if (h.endsWith(".")) h = h.slice(0, -1);
    return h;
  }

  function globToRegExp(g) {
    const body = g.replace(/[.+^${}()|[\]\\]/g, "\\$&")
                  .replace(/\*/g, ".*").replace(/\?/g, ".");
    return new RegExp("^" + body + "$");
  }

  /* Non-ASCII labels to punycode (".рф" -> ".xn--p1ai"); labels with wildcards stay as typed. */
  function asciiLabels(s) {
    if (/^[\x00-\x7f]*$/.test(s)) return s;
    return s.split(".").map((l) => {
      if (!l || /^[\x00-\x7f]*$/.test(l) || /[*?]/.test(l)) return l;
      try { return new URL("http://" + l + ".invalid").hostname.split(".")[0]; } catch (e) { return l; }
    }).join(".");
  }

  /* One line -> matcher, null for blank/comment, or {error}. */
  function compileLine(raw) {
    let s = raw.trim();
    if (!s || s.startsWith("#")) return null;
    let neg = false;
    if (s.startsWith("!")) { neg = true; s = s.slice(1).trim(); }
    if (!s) return { error: "empty exception" };

    if (s.indexOf("://") > 0) {
      try { s = new URL(s).hostname; } catch (e) { return { error: "bad URL" }; }
    }
    s = asciiLabels(s.toLowerCase());
    const cidr = parseCIDR(s);
    if (cidr) return { neg, kind: "cidr", src: raw.trim(), cidr };
    const ip = parseIP(normHost(s));
    if (ip) return { neg, kind: "cidr", src: raw.trim(), cidr: { v: ip.v, bytes: ip.bytes, bits: ip.bytes.length * 8 } };
    if (/[*?]/.test(s)) {
      if (!/^[a-z0-9.\-_*?]+$/.test(s)) return { error: "bad wildcard (host names only: letters, digits, . - _ * ?)" };
      return { neg, kind: "glob", src: raw.trim(), re: globToRegExp(s) };
    }
    s = normHost(s.replace(/^\.+/, ""));
    if (!/^[a-z0-9\-_]+(\.[a-z0-9\-_]+)*$/.test(s)) return { error: "bad domain" };
    return { neg, kind: "domain", src: raw.trim(), domain: s };
  }

  function emptyBucket() {
    return { domains: new Map(), globs: [], cidrs: [] };
  }

  function compileRuleSet(rs) {
    const out = {
      id: rs.id, name: rs.name, action: rs.action,
      pos: emptyBucket(), neg: emptyBucket(), errors: [], count: 0
    };
    String(rs.patterns || "").split(/\r?\n/).forEach((line, i) => {
      const m = compileLine(line);
      if (!m) return;
      if (m.error) { out.errors.push({ line: i + 1, text: line.trim(), msg: m.error }); return; }
      const b = m.neg ? out.neg : out.pos;
      out.count++;
      if (m.kind === "domain") b.domains.set(m.domain, m.src);
      else if (m.kind === "glob") b.globs.push(m);
      else b.cidrs.push(m);
    });
    return out;
  }

  function matchBucket(b, ctx) {
    if (b.domains.size) {
      let h = ctx.host;
      for (;;) {
        if (b.domains.has(h)) return b.domains.get(h);
        const i = h.indexOf(".");
        if (i < 0) break;
        h = h.slice(i + 1);
      }
    }
    for (const g of b.globs) if (g.re.test(ctx.host)) return g.src;
    if (ctx.ip) for (const c of b.cidrs) if (inCIDR(ctx.ip, c.cidr)) return c.src;
    return null;
  }

  /* ------------------------------------------------------------- config */

  /*
   * A clean config from anything stored or imported.  Nothing stored yet
   * (raw null/undefined) with firstRunNames [proxyName, directName] gives two
   * empty rule sets to type patterns into; they are not written to storage
   * here, so a first-run default can never overwrite a real config.
   */
  function normalizeConfig(raw, firstRunNames) {
    if (raw == null && firstRunNames)
      raw = { ruleSets: [
        { id: "first-proxy", name: firstRunNames[0], action: "proxy", patterns: "" },
        { id: "first-direct", name: firstRunNames[1], action: "direct", patterns: "" }] };
    const c = Object.assign({}, DEFAULT_CONFIG, raw && typeof raw === "object" ? raw : {});
    if (!MODES.includes(c.mode)) c.mode = "rules";
    c.bypassLocal = c.bypassLocal !== false;
    c.proxies = (Array.isArray(c.proxies) ? c.proxies : []).map((p) => ({
      id: String(p.id || uid()),
      name: String(p.name || p.host || "proxy"),
      type: PROXY_TYPES.includes(p.type) ? p.type : "socks",
      host: String(p.host || "").trim(),
      port: Math.min(65535, Math.max(0, parseInt(p.port, 10) || 0)),
      username: String(p.username || ""),
      password: String(p.password || ""),
      proxyDNS: p.proxyDNS !== false,
      fallbackDirect: !!p.fallbackDirect
    }));
    c.ruleSets = (Array.isArray(c.ruleSets) ? c.ruleSets : []).map((r) => ({
      id: String(r.id || uid()),
      name: String(r.name || "rules"),
      enabled: r.enabled !== false,
      action: ACTIONS.includes(r.action) ? r.action : "direct",
      patterns: String(r.patterns || "")
    }));
    const st = {};
    if (c.siteToggles && typeof c.siteToggles === "object")
      for (const [h, a] of Object.entries(c.siteToggles))
        if (ACTIONS.includes(a) && normHost(h)) st[normHost(h)] = a;
    c.siteToggles = st;
    if (!ACTIONS.includes(c.defaultAction)) c.defaultAction = "direct";
    c.activeProxy = String(c.activeProxy || "");
    if (!c.proxies.some((p) => p.id === c.activeProxy))
      c.activeProxy = c.proxies.length ? c.proxies[0].id : "";
    return c;
  }

  function compile(config) {
    const p = config.proxies.find((x) => x.id === config.activeProxy);
    return {
      config,
      proxy: p && p.host && p.port ? p : null,
      sets: config.ruleSets.filter((r) => r.enabled).map(compileRuleSet)
    };
  }

  /*
   * Decision for one URL: { action: "direct" | "proxy", reason, set?, pattern? }.
   * "proxy" means the active proxy; without a usable one it falls back to
   * direct with reason "missing-proxy".
   */
  function decide(compiled, url) {
    const cfg = compiled.config;
    const res = (action, reason, extra) => {
      if (action === "proxy" && !compiled.proxy)
        return Object.assign({ action: "direct", reason: "missing-proxy" }, extra);
      return Object.assign({ action, reason }, extra);
    };
    if (cfg.mode === "direct") return { action: "direct", reason: "mode-direct" };

    let u;
    try { u = new URL(url); } catch (e) { return { action: "direct", reason: "no-host" }; }
    const host = normHost(u.hostname);
    if (!host) return { action: "direct", reason: "no-host" };
    const ctx = { host, ip: parseIP(host) };

    if (cfg.bypassLocal && isLocalHost(host, ctx.ip)) return { action: "direct", reason: "local" };
    if (cfg.mode === "proxy") return res("proxy", "mode-proxy");

    const t = siteToggleOf(cfg, host);
    if (t) return res(t.action, "site", { site: t.site });

    for (const s of compiled.sets) {
      const hit = matchBucket(s.pos, ctx);
      if (hit === null) continue;
      if (matchBucket(s.neg, ctx) !== null) continue;
      return res(s.action, "rule", { set: s.name, setId: s.id, pattern: hit });
    }
    return res(cfg.defaultAction, "default");
  }

  /* The per-site toggle covering host (the most specific one), or null. */
  function siteToggleOf(cfg, host) {
    const st = cfg.siteToggles;
    for (let h = host; ;) {
      if (Object.prototype.hasOwnProperty.call(st, h)) return { site: h, action: st[h] };
      const i = h.indexOf(".");
      if (i < 0) return null;
      h = h.slice(i + 1);
    }
  }

  /*
   * New siteToggles after pressing the per-site button on url: flips the
   * current route of the site; a toggle equal to what the rules give anyway
   * is dropped.  Returns null for a page without a host.
   */
  function toggleSite(config, url) {
    const site = suggestPattern(url);
    if (!site) return null;
    const st = Object.assign({}, config.siteToggles);
    const now = decide(compile(config), url).action;
    const covering = siteToggleOf(config, normHost(new URL(url).hostname));
    if (covering && covering.site === site) delete st[site];   /* a parent's toggle stays */
    const want = now === "proxy" ? "direct" : "proxy";
    const without = decide(compile(Object.assign({}, config, { siteToggles: st })), url).action;
    if (without !== want) st[site] = want;
    return st;
  }

  /* proxy.onRequest return value for a decision. */
  function proxyInfo(compiled, action) {
    const p = action === "proxy" && compiled.proxy;
    if (!p) return { type: "direct" };
    const info = { type: p.type, host: p.host, port: p.port, failoverTimeout: 5 };
    if (p.type === "socks" || p.type === "socks4") {
      info.proxyDNS = p.proxyDNS;
      if (p.username) { info.username = p.username; info.password = p.password; }
    } else if (p.type === "https" && p.username) {
      info.proxyAuthorizationHeader = "Basic " + btoa(String.fromCharCode(...new TextEncoder().encode(p.username + ":" + p.password)));
    }
    return p.fallbackDirect ? [info, { type: "direct" }] : info;
  }

  /* A host line to add for a site: the host without a leading "www.". */
  function suggestPattern(url) {
    try {
      const h = normHost(new URL(url).hostname);
      return h.startsWith("www.") ? h.slice(4) : h;
    } catch (e) { return ""; }
  }

  return {
    PROXY_TYPES, MODES, ACTIONS, DEFAULT_CONFIG, uid,
    parseIP, parseCIDR, inCIDR, isLocalHost, compileLine, compileRuleSet,
    normalizeConfig, compile, decide, proxyInfo, suggestPattern, siteToggleOf, toggleSite
  };
})();

if (typeof module !== "undefined") module.exports = YFP;

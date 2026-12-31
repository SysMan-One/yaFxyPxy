/* Unit tests of lib/rules.js; run by tests/run-unit.sh in headless Firefox. */
"use strict";
let fails = 0, n = 0;
const out = (s) => (typeof dump === "function" ? dump(s + "\n") : console.log(s));
function eq(got, want, what) {
  n++;
  if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; out("FAIL " + what + ": got " + JSON.stringify(got) + " want " + JSON.stringify(want)); }
}

const P = { id: "p1", name: "BroProxy", type: "socks", host: "10.1.1.1", port: 3128 };
function cfg(extra) {
  return YFP.normalizeConfig(Object.assign({
    proxies: [P],
    ruleSets: [
      { name: "ru direct", action: "direct", patterns: ".ru\n.рф\n" },
      { name: "via proxy", action: "proxy", patterns: "*google*\nexample.org\n!mail.example.org\n10.20.0.0/16\n" }
    ]
  }, extra));
}
const route = (c, url) => YFP.decide(YFP.compile(c), url).action;

/* the user's examples */
let c = cfg();
eq(route(c, "https://yandex.ru/"), "direct", ".ru");
eq(route(c, "https://a.b.yandex.ru/x"), "direct", ".ru deep");
eq(route(c, "https://www.google.com/"), "proxy", "*google*");
eq(route(c, "https://googleapis.com/"), "proxy", "*google* prefix");
eq(route(c, "https://www.google.ru/"), "direct", "first set wins: google.ru direct");
eq(route(c, "https://xn--d1acufc.xn--p1ai/"), "direct", ".рф punycode");
eq(route(c, "https://rutube.com/"), "direct", ".ru does not match rutube.com (default direct)");
eq(route(c, "https://notru/"), "direct", "single label local");

/* domains, exceptions, cidr */
eq(route(c, "https://example.org/"), "proxy", "domain");
eq(route(c, "https://www.example.org/"), "proxy", "subdomain");
eq(route(c, "https://badexample.org/"), "direct", "not a suffix match");
eq(route(c, "https://mail.example.org/"), "direct", "exception");
eq(route(c, "http://10.20.3.4/"), "direct", "private cidr bypassLocal");
eq(route(cfg({ bypassLocal: false }), "http://10.20.3.4/"), "proxy", "cidr without bypass");
eq(route(c, "http://localhost:8080/"), "direct", "localhost");
eq(route(c, "about:blank"), "direct", "no host");

/* default, modes, missing proxy */
eq(route(cfg({ defaultAction: "proxy" }), "https://rutube.com/"), "proxy", "default proxy");
eq(route(cfg({ mode: "direct" }), "https://www.google.com/"), "direct", "mode direct");
eq(route(cfg({ mode: "proxy" }), "https://yandex.ru/"), "proxy", "mode proxy");
eq(route(cfg({ mode: "proxy" }), "http://127.0.0.1/"), "direct", "mode proxy keeps local direct");
eq(YFP.decide(YFP.compile(cfg({ proxies: [] })), "https://google.com/").reason, "missing-proxy", "no proxy");
eq(cfg({ proxies: [P, Object.assign({}, P, { id: "p2" })], activeProxy: "nope" }).activeProxy, "p1", "active fallback");

/* proxyInfo */
const ci = YFP.compile(cfg({ proxies: [Object.assign({ username: "u", password: "pw", fallbackDirect: true }, P)] }));
eq(YFP.proxyInfo(ci, "proxy"), [{ type: "socks", host: "10.1.1.1", port: 3128, failoverTimeout: 5, proxyDNS: true, username: "u", password: "pw" }, { type: "direct" }], "proxyInfo socks");
eq(YFP.proxyInfo(ci, "direct"), { type: "direct" }, "proxyInfo direct");
const hi = YFP.compile(cfg({ proxies: [Object.assign({}, P, { type: "https", username: "u", password: "p" })] }));
eq(YFP.proxyInfo(hi, "proxy").proxyAuthorizationHeader, "Basic dTpw", "https auth header");

/* per-site button */
c = cfg();
let st = YFP.toggleSite(c, "https://www.yandex.ru/");
eq(st, { "yandex.ru": "proxy" }, "toggle on");
c.siteToggles = st;
eq(route(c, "https://music.yandex.ru/"), "proxy", "toggle covers subdomains");
st = YFP.toggleSite(c, "https://yandex.ru/");
eq(st, {}, "toggle back drops the entry");
c.siteToggles = { "example.org": "direct" };
eq(route(c, "https://www.example.org/"), "direct", "toggle beats rule set");
st = YFP.toggleSite(c, "https://a.example.org/");
eq(st, { "example.org": "direct", "a.example.org": "proxy" }, "child toggle keeps parent");
eq(route(cfg({ siteToggles: { "yandex.ru": "proxy" }, mode: "direct" }), "https://yandex.ru/"), "direct", "mode beats toggle");

/* parser */
eq(YFP.compileLine("*.example.com").kind, "glob", "glob kind");
eq(YFP.compileLine("https://www.foo.com/a?b").domain, "www.foo.com", "url to domain");
eq(!!YFP.compileLine("/^x/").error, true, "no regular expressions");
eq(route(c, "https://maps.googleusercontent.com/"), "proxy", "*google* in the middle");
eq(route(cfg({ ruleSets: [{ action: "proxy", patterns: "cdn?.example.com\n" }] }), "https://cdn1.example.com/"), "proxy", "? one char");
eq(route(cfg({ ruleSets: [{ action: "proxy", patterns: "cdn?.example.com\n" }] }), "https://cdn12.example.com/"), "direct", "? exactly one");
eq(!!YFP.compileLine("foo bar").error, true, "bad domain");
eq(YFP.compileLine("# x"), null, "comment");
eq(YFP.inCIDR(YFP.parseIP("2001:db8::1"), YFP.parseCIDR("2001:db8::/32")), true, "v6 cidr");
eq(YFP.inCIDR(YFP.parseIP("::ffff:10.0.0.1"), YFP.parseCIDR("::ffff:10.0.0.0/104")), true, "v4-mapped");
eq(YFP.parseIP("1::2::3"), null, "bad v6");
eq(route(c, "http://[fd00::5]/"), "direct", "v6 ula local");
eq(YFP.compileRuleSet({ patterns: "a.com\nb c\n!x.com\n#\n" }).errors.length, 1, "error count");
eq(YFP.suggestPattern("https://www.Kino.RU:8443/x"), "kino.ru", "suggest");

/* lib/errors.js */
eq(YFE.lookup("NS_ERROR_ABORT"), { key: "err_NS_ERROR_ABORT", who: "page" }, "err abort");
eq(YFE.lookup("NS_ERROR_PROXY_AUTHENTICATION_FAILED").who, "proxy", "err proxy auth");
eq(YFE.lookup("NS_ERROR_PROXY_NOT_FOUND").key, "err_PROXY_GENERIC", "err proxy generic");
eq(YFE.lookup("SEC_ERROR_OCSP_BAD_HTTP_RESPONSE").key, "err_TLS_GENERIC", "err tls generic");
eq(YFE.lookup("SSL_ERROR_BAD_CERT_DOMAIN").key, "err_SSL_ERROR_BAD_CERT_DOMAIN", "err tls specific");
eq(YFE.lookup("toString"), null, "err no prototype leak");
eq(YFE.lookup("NS_ERROR_SOMETHING_NEW"), null, "err unknown shown as is");
eq(YFE.lookup(undefined), null, "err empty");

out((fails ? "UNIT FAILED " : "UNIT OK ") + (n - fails) + "/" + n);
window.close();

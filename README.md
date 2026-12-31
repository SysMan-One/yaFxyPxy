# yaFxyPxy

**English** | [Русский](README_RU.md)

A small Firefox extension in the spirit of FoxyProxy, only simpler: a list of
proxies with one of them active, and patterns that send traffic either through
that proxy or directly.  Made with BroProxy in mind (SOCKS5/4 and HTTP on one
port, 3128 by default), works with any SOCKS5, SOCKS4, HTTP or HTTPS proxy.

## Download

Signed by Mozilla, for Firefox 140 or later - the latest release:

- GitHub: https://github.com/SysMan-One/yaFxyPxy/releases/latest
- GitLab: https://gitlab.com/SysMan-One/yaFxyPxy/-/releases/permalink/latest

Download `yafxypxy-<version>.xpi` and drop it onto a Firefox window, or
about:addons -> gear -> "Install Add-on From File".

## Use

- **Toolbar button**: the big button switches the current site (with its
  subdomains) between "through the proxy" and "direct"; it beats the rule sets.
  The badge shows `P` on tabs that go through the proxy, `off` / `all` when the
  mode sends everything direct / through the proxy.  Also there: the active
  proxy, the mode, and "add a pattern to a rule set".
- **Log** (popup -> Log): every request with its route (which proxy or
  direct), why (rule set and pattern, site button, default), the result
  (status or error) - filter by text, proxy/direct/errors, this tab only.
  The last 1000 requests, kept until Firefox restarts (never written to disk).
  The window is freely resizable and comes back with its last size and place;
  Ctrl+/Ctrl- zoom works.  Columns: drag a header to move it (or Alt+Left/Right on a
  focused header), drag the header's right edge to resize, double-click the edge to
  fit the content; "Reset columns" restores the defaults.  Widths and order are kept
  in the extension storage.  Hover an error in the Result column for what it means.
- **Settings** (about:addons -> yaFxyPxy -> Options): proxies (the radio button
  picks the active one), the per-site switches, rule sets, a URL tester,
  export/import.

Rule sets are checked top to bottom, the first match wins; a set says only
"through the proxy" or "direct".  Nothing matched - the default action.
Localhost, private networks, `*.local` and names without a dot always go
direct (an option).

## Patterns (one per line)

    .ru                 ru and every *.ru        (example.com = .example.com)
    .рф                 IDN domains are converted to punycode
    *google*            any host with "google" in it (* any run, ? one char)
    *.example.com       subdomains only, not example.com itself
    10.0.0.0/8  fd00::/8  192.168.1.10      hosts given as IP literals
    !mail.google.com    exception inside the set
    # comment

## What the errors in the log mean

The Result column shows Firefox's own error code; hover it for the explanation.
"Points to" is where to look first (codes from Firefox's `ErrorList.py`).

| Code | Meaning | Points to |
|---|---|---|
| `NS_ERROR_ABORT`, `NS_BINDING_ABORTED` | cancelled before it finished (page, navigation, reload, extension, blocker, a newer request); usually not a failure | page |
| `NS_ERROR_NET_RESET` | connection made, closed/reset before any data | network or server |
| `NS_ERROR_NET_INTERRUPT`, `NS_ERROR_NET_PARTIAL_TRANSFER` | transfer cut in the middle | network |
| `NS_ERROR_NET_TIMEOUT` | no answer in time | network, server or proxy |
| `NS_ERROR_CONNECTION_REFUSED` | the server refused the connection | server |
| `NS_ERROR_UNKNOWN_HOST` | name not resolved (DNS) | network |
| `NS_ERROR_UNKNOWN_PROXY_HOST` | the proxy's own name not resolved | proxy settings |
| `NS_ERROR_PROXY_CONNECTION_REFUSED` | the proxy refused the connection | proxy |
| `NS_ERROR_PROXY_AUTHENTICATION_FAILED` (407) | login/password rejected | proxy |
| `NS_ERROR_PROXY_BAD_GATEWAY` / `_GATEWAY_TIMEOUT` (502/504) | the proxy could not reach / waited for the target | proxy |
| other `NS_ERROR_PROXY_*` | the proxy answered with that HTTP status | proxy |
| `NS_ERROR_OFFLINE` | Firefox is offline | browser |
| `NS_ERROR_DOCUMENT_NOT_CACHED` | cache-only load, not in the cache | page |
| `NS_ERROR_CORRUPTED_CONTENT` | damaged data (encoding, cut body) | proxy or server |
| `NS_ERROR_INTERCEPTION_FAILED` | the site's service worker failed | page |
| `NS_ERROR_REDIRECT_LOOP` | too many or circular redirects | page |
| `NS_ERROR_NET_INADEQUATE_SECURITY` | HTTP/2 with too weak TLS settings | server |
| `NS_ERROR_CONTENT_BLOCKED`, `_BLOCKED_BY_POLICY`, `_PORT_ACCESS_NOT_ALLOWED` | blocked by a blocker / policy / restricted port | browser |
| `SEC_ERROR_*`, `SSL_ERROR_*`, `MOZILLA_PKIX_ERROR_*` | certificate or TLS problem (unknown issuer, expired, wrong name, self-signed, no common cipher...) | server, or a proxy/antivirus that replaces certificates |
| `NS_ERROR_FAILURE`, `NS_ERROR_NOT_AVAILABLE` | generic, no detail | look at neighbouring requests and the proxy |

Unknown codes are shown as they are.

## Notes

- HTTP proxy login: answered from the stored user/password on the proxy's 407;
  SOCKS5 login is passed directly; HTTPS proxy gets a Proxy-Authorization header.
  Passwords are kept in plain text in the extension storage; export leaves them
  out unless asked.
- A proxy that does not answer makes the request fail, unless "go direct if the
  proxy is down" is set for it.
- Private windows: allow the extension there in about:addons.
- Firefox 140 or later (Manifest V3).

## Build and test

    ./build.sh [outdir]          # -> yafxypxy-<version>.xpi (unsigned)
    tests/run-unit.sh            # pattern/routing logic, headless Firefox
    tests/run-e2e.sh             # installs a test build, routes pages to a local test proxy
    IDLE=1 tests/run-e2e.sh      # the same after Firefox suspends the background script (~40 s)

Signing (AMO API keys in `~/.netrc` as
`machine addons.mozilla.org login <JWT issuer> password <JWT secret>`):

    tools/amo-sign.py <file.xpi> [outdir]      # unlisted: signed for self-distribution
    tools/amo-sign.py <file.xpi> --listed      # public listing on addons.mozilla.org (reviewed)

Try it: about:debugging -> This Firefox -> Load Temporary Add-on -> manifest.json.
A permanent install needs a signed .xpi (addons.mozilla.org, "on your own"
distribution), or Firefox ESR/Developer/Nightly with
`xpinstall.signatures.required = false`.

## License

Apache License 2.0 - see [LICENSE](LICENSE) and [NOTICE](NOTICE).

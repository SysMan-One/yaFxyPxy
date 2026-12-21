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

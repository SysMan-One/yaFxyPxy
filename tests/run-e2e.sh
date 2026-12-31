#!/bin/sh
# End-to-end: installs a test build of the extension into a throw-away headless
# Firefox profile, routes test pages to tests/e2e/proxy.py and checks its log.
# IDLE=1: let Firefox suspend the background script after 2 s idle and check
# that a request made 20 s later (page /a refreshes to /late) is still routed.
set -e
here=$(cd "$(dirname "$0")" && pwd); src=$(dirname "$here")
work=$(mktemp -d "${TMPDIR:-/tmp}/yfp-e2e.XXXXXX")
port=$((20000 + $$ % 20000))
python3 -I "$here/e2e/proxy.py" $port "$work/log" & ppid=$!
trap 'kill $ppid 2>/dev/null; [ -n "$fpid" ] && kill $fpid 2>/dev/null; rm -rf "$work"' EXIT

mkdir -p "$work/build" "$work/prof/extensions"
(cd "$src" && cp -r manifest.json background.js lib popup options log icons _locales "$work/build/")
sed "s/@PORT@/$port/" "$here/e2e/seed.js" > "$work/build/seed.js"
python3 -I - "$work/build/manifest.json" <<'P'
import json, sys
m = json.load(open(sys.argv[1])); m["background"]["scripts"].append("seed.js"); m["permissions"].append("tabs")
json.dump(m, open(sys.argv[1], "w"))
P
(cd "$work/build" && zip -qr "$work/prof/extensions/yafxypxy@starlet.xpi" .)
cat > "$work/prof/user.js" <<'P'
user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.enabledScopes", 15);
user_pref("dom.security.https_first", false);
user_pref("dom.security.https_only_mode", false);
user_pref("browser.fixup.alternate.enabled", false);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("network.proxy.type", 0);
P
if [ -n "$IDLE" ]; then cat >> "$work/prof/user.js" <<'P'
user_pref("extensions.background.idle.timeout", 2000);
user_pref("network.captive-portal-service.enabled", false);
user_pref("network.connectivity-service.enabled", false);
user_pref("services.settings.server", "http://127.0.0.1:9/");
user_pref("app.update.enabled", false);
user_pref("app.update.auto", false);
user_pref("browser.safebrowsing.malware.enabled", false);
user_pref("browser.safebrowsing.phishing.enabled", false);
user_pref("browser.safebrowsing.downloads.enabled", false);
user_pref("browser.safebrowsing.provider.mozilla.updateURL", "");
user_pref("extensions.getAddons.cache.enabled", false);
user_pref("extensions.update.enabled", false);
user_pref("extensions.systemAddon.update.enabled", false);
user_pref("toolkit.telemetry.enabled", false);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("browser.newtabpage.enabled", false);
user_pref("browser.region.network.url", "");
user_pref("browser.search.update", false);
user_pref("network.dns.disablePrefetch", true);
user_pref("network.prefetch-next", false);
user_pref("network.predictor.enabled", false);
user_pref("messaging-system.rsexperimentloader.enabled", false);
user_pref("network.trr.mode", 5);
user_pref("privacy.query_stripping.enabled", false);
user_pref("browser.topsites.contile.enabled", false);
user_pref("network.http.speculative-parallel-limit", 0);
P
fi
cat >> "$work/prof/user.js" <<'P'
user_pref("browser.dom.window.dump.enabled", true);
user_pref("devtools.console.stdout.content", true);
P
firefox --headless --no-remote --profile "$work/prof" about:blank >"$work/ff.log" 2>&1 & fpid=$!
i=0
if [ -n "$IDLE" ]; then
  while [ $i -lt 80 ] && ! grep -q "/late" "$work/log" 2>/dev/null; do i=$((i+1)); sleep 0.5; done
  sleep 1
  sort -u "$work/log" 2>/dev/null | grep late | sed 's/^/  proxy saw: /'
  rc=0; grep -E "^E2E (LOGSTART|SUSPEND)" "$work/ff.log" | sed "s/^/  /"
  if grep -q 'GET http://www.alpha.test/late auth=1' "$work/log" 2>/dev/null; then
    echo "ok   routed after the background was suspended"
  else echo "FAIL not routed after the background was suspended"; rc=1; fi
  # after a suspension the next start must get the log back
  case $(awk '/^E2E SUSPEND/ { s = 1 } s && /^E2E LOGSTART/ { print ($3 > 0 ? "kept" : "lost"); exit }
              END { if (!s) print "nosuspend" }' "$work/ff.log") in
    kept) echo "ok   the log survived the suspension" ;;
    lost) echo "FAIL the log was lost with the suspension"; rc=1 ;;
    *)    echo "FAIL Firefox did not suspend the background: the test proves nothing"; rc=1 ;;
  esac
  [ $rc = 0 ] && echo "E2E IDLE OK" || echo "E2E IDLE FAILED"
  exit $rc
fi
while [ $i -lt 80 ] && ! grep -q "E2E DONE" "$work/ff.log"; do   # pages, then the log and pictures
  i=$((i+1)); sleep 0.5
done
if [ -n "$SHOTS" ]; then                 # SHOTS=<dir>: keep the pictures of the log and settings pages
  mkdir -p "$SHOTS"; grep -v "^E2E SHOT" "$work/ff.log" > "$SHOTS/firefox.log" || true
  grep '^E2E SHOT ' "$work/ff.log" | while read -r _ _ name data; do
    printf '%s' "$data" | base64 -d > "$SHOTS/$name.png"; done
fi
sort -u "$work/log" 2>/dev/null | sed 's/^/  proxy saw: /'
rc=0
check() { if grep -q "$1" "$work/log" 2>/dev/null; then r=yes; else r=no; fi
          [ "$r" = "$2" ] && echo "ok   $3" || { echo "FAIL $3"; rc=1; }; }
check 'GET http://www.alpha.test/a auth=1' yes "*alpha* via proxy, credentials sent"
check 'beta.test'                          no  "beta.test direct (default)"
check 'GET http://sub.gamma.test/g auth=1' yes "site button gamma.test covers subdomain"
check 'alpha.ru'                           no  ".ru direct beats later *alpha*"
check 'alpha-off.test'                     no  "site button direct beats *alpha*"
logged() { if grep -q "^E2E LOG $1" "$work/ff.log"; then echo "ok   log: $2"; else echo "FAIL log: $2"; rc=1; fi; }
logged 'proxy http://www.alpha.test/a 200 rule 1' "alpha via proxy, 200, rule, proxy login"
logged 'direct http://beta.test/b NS_ERROR_UNKNOWN_HOST default' "beta direct, DNS error, default"
logged 'proxy http://sub.gamma.test/g 200 site' "gamma via proxy by the site button"
logged 'direct http://alpha.ru/r [A-Z_]* rule' "alpha.ru direct by rule"
grep "^E2E COLS " "$work/ff.log" | sed 's/^E2E COLS /  cols: /'
grep -q "^E2E COLS ok" "$work/ff.log" || rc=1
if grep -q "^E2E COLS FAIL" "$work/ff.log"; then echo "FAIL log page columns"; rc=1; fi
[ $rc = 0 ] && echo "E2E OK" || { echo "E2E FAILED"; grep -E "E2E|yaFxyPxy|Error" "$work/ff.log" | head -20; }
exit $rc

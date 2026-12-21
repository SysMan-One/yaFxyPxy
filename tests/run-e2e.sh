#!/bin/sh
# End-to-end: installs a test build of the extension into a throw-away headless
# Firefox profile, routes test pages to tests/e2e/proxy.py and checks its log.
set -e
here=$(cd "$(dirname "$0")" && pwd); src=$(dirname "$here")
work=$(mktemp -d "${TMPDIR:-/tmp}/yfp-e2e.XXXXXX")
port=$((20000 + $$ % 20000))
python3 -I "$here/e2e/proxy.py" $port "$work/log" & ppid=$!
trap 'kill $ppid 2>/dev/null; [ -n "$fpid" ] && kill $fpid 2>/dev/null; rm -rf "$work"' EXIT

mkdir -p "$work/build" "$work/prof/extensions"
(cd "$src" && cp -r manifest.json background.js lib popup options icons _locales "$work/build/")
sed "s/@PORT@/$port/" "$here/e2e/seed.js" > "$work/build/seed.js"
python3 -I - "$work/build/manifest.json" <<'P'
import json, sys
m = json.load(open(sys.argv[1])); m["background"]["scripts"].append("seed.js"); m["permissions"].append("tabs")
json.dump(m, open(sys.argv[1], "w"))
P
(cd "$work/build" && zip -qr "$work/prof/extensions/yafxypxy@workbench.local.xpi" .)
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
user_pref("browser.dom.window.dump.enabled", true);
user_pref("devtools.console.stdout.content", true);
P
firefox --headless --no-remote --profile "$work/prof" about:blank >"$work/ff.log" 2>&1 & fpid=$!
i=0
while [ $i -lt 40 ] && ! { grep -q gamma "$work/log" 2>/dev/null && grep -q 'alpha.test.*auth=1' "$work/log"; }; do
  i=$((i+1)); sleep 0.5
done
sleep 2                                  # let the direct/late ones show up if they would
sort -u "$work/log" 2>/dev/null | sed 's/^/  proxy saw: /'
rc=0
check() { if grep -q "$1" "$work/log" 2>/dev/null; then r=yes; else r=no; fi
          [ "$r" = "$2" ] && echo "ok   $3" || { echo "FAIL $3"; rc=1; }; }
check 'GET http://www.alpha.test/a auth=1' yes "*alpha* via proxy, credentials sent"
check 'beta.test'                          no  "beta.test direct (default)"
check 'GET http://sub.gamma.test/g auth=1' yes "site button gamma.test covers subdomain"
check 'alpha.ru'                           no  ".ru direct beats later *alpha*"
check 'alpha-off.test'                     no  "site button direct beats *alpha*"
[ $rc = 0 ] && echo "E2E OK" || { echo "E2E FAILED"; grep -E "E2E|yaFxyPxy|Error" "$work/ff.log" | head -20; }
exit $rc

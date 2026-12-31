#!/bin/sh
# Runs tests/unit.js in a throw-away headless Firefox profile; prints FAIL lines and a summary.
set -e
here=$(cd "$(dirname "$0")" && pwd)
prof=$(mktemp -d "${TMPDIR:-/tmp}/yfp-unit.XXXXXX")
trap 'rm -rf "$prof"' EXIT
cat > "$prof/user.js" <<'P'
user_pref("browser.dom.window.dump.enabled", true);
user_pref("dom.allow_scripts_to_close_windows", true);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
P
timeout 60 firefox --headless --no-remote --profile "$prof" "file://$here/unit.html" 2>/dev/null \
  | grep -E '^(FAIL|UNIT)' | tee "$prof/out"
grep -q '^UNIT OK' "$prof/out"
# every _locales file has the same keys, and every error code of lib/errors.js has its text in each
python3 -I - "$here/.." <<'P'
import json, re, sys
root = sys.argv[1]
loc = {l: json.load(open(f"{root}/_locales/{l}/messages.json")) for l in ("en", "ru")}
bad = 0
if set(loc["en"]) != set(loc["ru"]):
    print("FAIL locale keys differ:", sorted(set(loc["en"]) ^ set(loc["ru"]))); bad = 1
src = open(f"{root}/lib/errors.js").read()
keys = ["err_" + c for c in re.findall(r"^\s+([A-Z][A-Z0-9_]+): \"", src, re.M)] + ["err_PROXY_GENERIC", "err_TLS_GENERIC"]
keys += ["errWho_" + w for w in ("proxy", "network", "page", "tls", "other")]
for l, d in loc.items():
    for k in keys:
        if k not in d: print("FAIL", l, "lacks", k); bad = 1
print("UNIT LOCALES OK" if not bad else "UNIT LOCALES FAILED")
sys.exit(bad)
P

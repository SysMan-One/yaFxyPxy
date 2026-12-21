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

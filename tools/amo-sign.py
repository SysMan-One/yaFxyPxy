#!/usr/bin/env python3
"""Sign an .xpi on addons.mozilla.org (AMO API v5) without web-ext.

    tools/amo-sign.py <file.xpi> [outdir] [--listed]

Credentials: ~/.netrc entry
    machine addons.mozilla.org login <JWT issuer> password <JWT secret>
(keys from https://addons.mozilla.org/developers/addon/api/key/).

Default channel "unlisted": signed for self-distribution, no public listing.
The signed file goes to <outdir> (default: next to the input) as
<name>-signed.xpi.
"""
import base64, hashlib, hmac, json, netrc, os, sys, time, urllib.error, urllib.request, uuid, zipfile

API = "https://addons.mozilla.org/api/v5"
HOST = "addons.mozilla.org"


def die(msg):
    sys.stderr.write("amo-sign: " + msg + "\n")
    sys.exit(1)


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def jwt(issuer, secret):
    now = int(time.time())
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = b64(json.dumps({"iss": issuer, "jti": str(uuid.uuid4()), "iat": now, "exp": now + 60}).encode())
    sig = b64(hmac.new(secret.encode(), head + b"." + body, hashlib.sha256).digest())
    return (head + b"." + body + b"." + sig).decode()


class Amo:
    def __init__(self):
        try:
            auth = netrc.netrc().authenticators(HOST)
        except (FileNotFoundError, netrc.NetrcParseError) as e:
            die("~/.netrc: %s" % e)
        if not auth or not auth[0] or not auth[2]:
            die("no '%s' entry with login (JWT issuer) and password (JWT secret) in ~/.netrc" % HOST)
        self.issuer, self.secret = auth[0], auth[2]

    def call(self, method, path, data=None, ctype=None, raw=False, ok404=False):
        url = path if path.startswith("http") else API + path
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Authorization", "JWT " + jwt(self.issuer, self.secret))
        req.add_header("User-Agent", "amo-sign/1")
        if ctype:
            req.add_header("Content-Type", ctype)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                body = r.read()
        except urllib.error.HTTPError as e:
            if ok404 and e.code == 404:
                return None
            die("%s %s: HTTP %d %s" % (method, url, e.code, e.read().decode(errors="replace")[:2000]))
        return body if raw else json.loads(body or b"{}")

    def json(self, method, path, obj):
        return self.call(method, path, json.dumps(obj).encode(), "application/json")


def multipart(fields, fname, fdata):
    bnd = uuid.uuid4().hex
    out = []
    for k, v in fields.items():
        out.append(('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (bnd, k, v)).encode())
    out.append(('--%s\r\nContent-Disposition: form-data; name="upload"; filename="%s"\r\n'
                'Content-Type: application/x-xpinstall\r\n\r\n' % (bnd, fname)).encode())
    out.append(fdata + b"\r\n")
    out.append(("--%s--\r\n" % bnd).encode())
    return b"".join(out), "multipart/form-data; boundary=" + bnd


def poll(what, fn, limit=900, step=5):
    """Call fn() until it returns non-None; at most `limit` seconds."""
    end = time.time() + limit
    while time.time() < end:
        r = fn()
        if r is not None:
            return r
        time.sleep(step)
    die("timed out waiting for " + what)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    channel = "listed" if "--listed" in sys.argv else "unlisted"
    if not args:
        die(__doc__.strip().splitlines()[2].strip())
    xpi = args[0]
    outdir = args[1] if len(args) > 1 else os.path.dirname(os.path.abspath(xpi))
    with zipfile.ZipFile(xpi) as z:
        man = json.loads(z.read("manifest.json"))
    guid = man["browser_specific_settings"]["gecko"]["id"]
    ver = man["version"]
    amo = Amo()

    data, ctype = multipart({"channel": channel}, os.path.basename(xpi), open(xpi, "rb").read())
    up = amo.call("POST", "/addons/upload/", data, ctype)
    print("uploaded %s %s (%s), validating..." % (guid, ver, channel))

    def validated():
        u = amo.call("GET", "/addons/upload/%s/" % up["uuid"])
        return u if u.get("processed") else None
    up = poll("validation", validated)
    if not up.get("valid"):
        msgs = (up.get("validation") or {}).get("messages", [])
        for m in msgs:
            if m.get("type") == "error":
                print("  error: %s %s" % (m.get("message"), m.get("file") or ""))
        die("validation failed")

    if amo.call("GET", "/addons/addon/%s/" % guid, ok404=True) is None:
        a = amo.json("PUT", "/addons/addon/%s/" % guid, {"version": {"upload": up["uuid"]}})
        v = a.get("current_version") or a.get("latest_unlisted_version")
        print("add-on created")
    else:
        v = amo.json("POST", "/addons/addon/%s/versions/" % guid, {"upload": up["uuid"]})
    if not v or "id" not in v:
        v = poll("version", lambda: next((x for x in amo.call(
            "GET", "/addons/addon/%s/versions/?filter=all_with_unlisted" % guid)["results"]
            if x["version"] == ver), None))
    print("version %s id %s, waiting for signing..." % (ver, v["id"]))

    def signed():
        x = amo.call("GET", "/addons/addon/%s/versions/%s/" % (guid, v["id"]))
        f = x.get("file") or {}
        if f.get("status") == "public" and f.get("url"):
            return f
        if f.get("status") == "disabled":
            die("the version was rejected or disabled on AMO")
        return None
    f = poll("signing", signed, limit=1800, step=15)

    os.makedirs(outdir, exist_ok=True)
    out = os.path.join(outdir, os.path.basename(xpi)[:-4] + "-signed.xpi")
    with open(out, "wb") as o:
        o.write(amo.call("GET", f["url"], raw=True))
    print(out)


if __name__ == "__main__":
    main()

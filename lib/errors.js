/* yaFxyPxy - what a webRequest error string means: which side it points to and the _locales key of the text. */
"use strict";
var YFE = (() => {
  /* code -> who: "proxy" the proxy or the way to it, "network" the net or the server,
     "page" the page / browser / an extension itself, "tls" certificate or secure-channel trouble, "other" unspecific */
  const CODES = {
    NS_ERROR_ABORT: "page",
    NS_BINDING_ABORTED: "page",
    NS_ERROR_NET_RESET: "network",
    NS_ERROR_NET_INTERRUPT: "network",
    NS_ERROR_NET_TIMEOUT: "network",
    NS_ERROR_CONNECTION_REFUSED: "network",
    NS_ERROR_UNKNOWN_HOST: "network",
    NS_ERROR_UNKNOWN_PROXY_HOST: "proxy",
    NS_ERROR_PROXY_CONNECTION_REFUSED: "proxy",
    NS_ERROR_PROXY_AUTHENTICATION_FAILED: "proxy",
    NS_ERROR_PROXY_BAD_GATEWAY: "proxy",
    NS_ERROR_PROXY_GATEWAY_TIMEOUT: "proxy",
    NS_ERROR_PROXY_FORBIDDEN: "proxy",
    NS_ERROR_PROXY_TOO_MANY_REQUESTS: "proxy",
    NS_ERROR_PROXY_SERVICE_UNAVAILABLE: "proxy",
    NS_ERROR_OFFLINE: "network",
    NS_ERROR_DOCUMENT_NOT_CACHED: "page",
    NS_ERROR_CORRUPTED_CONTENT: "network",
    NS_ERROR_INTERCEPTION_FAILED: "page",
    NS_ERROR_REDIRECT_LOOP: "page",
    NS_ERROR_NET_PARTIAL_TRANSFER: "network",
    NS_ERROR_NET_INADEQUATE_SECURITY: "tls",
    NS_ERROR_CONTENT_BLOCKED: "page",
    NS_ERROR_BLOCKED_BY_POLICY: "page",
    NS_ERROR_PORT_ACCESS_NOT_ALLOWED: "page",
    NS_ERROR_FAILURE: "other",
    NS_ERROR_NOT_AVAILABLE: "other",
    SEC_ERROR_UNKNOWN_ISSUER: "tls",
    SEC_ERROR_EXPIRED_CERTIFICATE: "tls",
    SEC_ERROR_REVOKED_CERTIFICATE: "tls",
    SEC_ERROR_UNTRUSTED_ISSUER: "tls",
    SEC_ERROR_UNTRUSTED_CERT: "tls",
    SSL_ERROR_BAD_CERT_DOMAIN: "tls",
    SSL_ERROR_NO_CYPHER_OVERLAP: "tls",
    SSL_ERROR_PROTOCOL_VERSION_ALERT: "tls",
    SSL_ERROR_RX_RECORD_TOO_LONG: "tls",
    MOZILLA_PKIX_ERROR_SELF_SIGNED_CERT: "tls",
    MOZILLA_PKIX_ERROR_MITM_DETECTED: "tls"
  };
  const SSL_RE = /^(SEC_ERROR_|SSL_ERROR_|MOZILLA_PKIX_ERROR_|SEC_ERROR|SSL_ERROR)/;
  /* -> { key: "<_locales key of the text>", who } or null for an unknown code */
  function lookup(code) {
    code = String(code || "");
    if (Object.prototype.hasOwnProperty.call(CODES, code)) return { key: "err_" + code, who: CODES[code] };
    if (/^NS_ERROR_PROXY_/.test(code)) return { key: "err_PROXY_GENERIC", who: "proxy" };
    if (SSL_RE.test(code)) return { key: "err_TLS_GENERIC", who: "tls" };
    return null;
  }
  return { CODES, lookup };
})();

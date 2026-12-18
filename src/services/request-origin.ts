const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Keep production origins strict; allow the equivalent local address used to open the app.
export function applicationOrigin(request: Request, configured = process.env.APP_URL) {
  let actual = new URL(request.url);
  if (!configured) return actual.origin;
  const expected = new URL(configured);
  // Next's server URL may use localhost internally even when the browser uses 127.0.0.1.
  if (loopbackHosts.has(expected.hostname)) {
    try {
      const host = request.headers.get("host");
      if (host) {
        const browserAddress = new URL(actual.protocol + "//" + host);
        if (loopbackHosts.has(browserAddress.hostname)) actual = browserAddress;
      }
    } catch { /* Malformed Host falls back to the validated request URL. */ }
  }
  if (loopbackHosts.has(expected.hostname) && loopbackHosts.has(actual.hostname) &&
      expected.protocol === actual.protocol && expected.port === actual.port) return actual.origin;
  return expected.origin;
}

export function registeredEngineOrigin(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash ||
    !/^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname)) throw new Error("Unexpected engine host");
  return url.origin;
}

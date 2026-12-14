// Generated from .env by `npm run configure`.
const configuredApiUrl = "http://localhost:3000";
const localHosts = ["localhost", "127.0.0.1"];
window.BAAGH_CHAL_API_URL =
  configuredApiUrl ||
  (localHosts.includes(window.location.hostname) &&
  window.location.port !== "3000"
    ? `${window.location.protocol}//${window.location.hostname}:3000`
    : "");

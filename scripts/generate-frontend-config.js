const fs = require("node:fs");
const path = require("node:path");

const frontendDirectory = path.resolve(__dirname, "..");
const envPath = path.join(frontendDirectory, ".env");
const configPath = path.join(frontendDirectory, "config.js");
let apiUrl = "";

if (fs.existsSync(envPath)) {
  const entry = fs.readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .find(line => /^\s*BAAGH_CHAL_API_URL\s*=/.test(line));
  if (entry) {
    apiUrl = entry.replace(/^\s*BAAGH_CHAL_API_URL\s*=\s*/, "").trim();
    if (
      (apiUrl.startsWith('"') && apiUrl.endsWith('"')) ||
      (apiUrl.startsWith("'") && apiUrl.endsWith("'"))
    ) {
      apiUrl = apiUrl.slice(1, -1);
    }
  }
}

if (apiUrl) {
  let parsedUrl;
  try {
    parsedUrl = new URL(apiUrl);
  } catch {
    throw new Error("BAAGH_CHAL_API_URL must be a valid HTTP(S) URL.");
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("BAAGH_CHAL_API_URL must use HTTP or HTTPS.");
  }
  apiUrl = parsedUrl.origin;
}

const config = `// Generated from .env by \`npm run configure\`.
const configuredApiUrl = ${JSON.stringify(apiUrl)};
const localHosts = ["localhost", "127.0.0.1"];
window.BAAGH_CHAL_API_URL =
  configuredApiUrl ||
  (localHosts.includes(window.location.hostname) &&
  window.location.port !== "3000"
    ? \`\${window.location.protocol}//\${window.location.hostname}:3000\`
    : "");
`;

fs.writeFileSync(configPath, config);

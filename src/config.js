import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Minimal .env loader (no extra dependency). Existing env vars win.
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!(key in process.env)) process.env[key] = val;
  }
}
loadDotEnv(path.join(ROOT, ".env"));

export const config = {
  clientId: process.env.LINKEDIN_CLIENT_ID || "",
  clientSecret: process.env.LINKEDIN_CLIENT_SECRET || "",
  redirectUri: process.env.LINKEDIN_REDIRECT_URI || "http://localhost:8765/callback",
  // LinkedIn versioned API header, format YYYYMM. Bump if LinkedIn says the version is sunset.
  apiVersion: process.env.LINKEDIN_VERSION || "202611",
  scopes: ["openid", "profile", "w_member_social"],
  devtoKey: process.env.DEVTO_API_KEY || "",
  tokenDir: process.env.LINKEDIN_TOKEN_DIR || path.join(os.homedir(), ".linkedin-mcp"),
};

export const tokenFile = () => path.join(config.tokenDir, "token.json");

export function requireAppCredentials() {
  if (!config.clientId || !config.clientSecret) {
    throw new Error(
      "LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET are not set. Copy .env.example to .env in the project folder and fill them in."
    );
  }
}

import fs from "node:fs";
import http from "node:http";
import crypto from "node:crypto";
import { exec } from "node:child_process";
import { config, tokenFile, requireAppCredentials } from "./config.js";

export function readToken() {
  try {
    const t = JSON.parse(fs.readFileSync(tokenFile(), "utf8"));
    return t;
  } catch {
    return null;
  }
}

function saveToken(t) {
  fs.mkdirSync(config.tokenDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(tokenFile(), JSON.stringify(t, null, 2), { mode: 0o600 });
}

export function tokenStatus() {
  const t = readToken();
  if (!t) return { loggedIn: false, reason: "no token yet" };
  const msLeft = t.expires_at - Date.now();
  return {
    loggedIn: msLeft > 60_000,
    name: t.name,
    personUrn: t.person_urn,
    expiresAt: new Date(t.expires_at).toISOString(),
    daysLeft: Math.max(0, Math.floor(msLeft / 86_400_000)),
  };
}

export function getAccessToken() {
  const t = readToken();
  if (!t) throw new Error("Not logged in to LinkedIn. Run the linkedin_login tool (or `npm run login`).");
  if (t.expires_at - Date.now() < 60_000)
    throw new Error("LinkedIn token expired. Run the linkedin_login tool (or `npm run login`) again.");
  return t;
}

function openInBrowser(url) {
  const cmd = process.platform === "darwin" ? `open "${url}"` : process.platform === "win32" ? `start "" "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

let pendingLogin = null;

/**
 * Starts the OAuth 2.0 authorization-code flow:
 * spins up a one-shot local server on the redirect URI, opens LinkedIn's consent page,
 * exchanges the code for a token and stores it in ~/.linkedin-mcp/token.json (chmod 600).
 * Resolves with the auth URL immediately via onUrl, and the final status via the promise.
 */
export function login({ open = true, onUrl } = {}) {
  requireAppCredentials();
  if (pendingLogin) return pendingLogin;

  const redirect = new URL(config.redirectUri);
  const state = crypto.randomBytes(16).toString("hex");
  const authUrl =
    "https://www.linkedin.com/oauth/v2/authorization?" +
    new URLSearchParams({
      response_type: "code",
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      state,
      scope: config.scopes.join(" "),
    }).toString();

  pendingLogin = new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, config.redirectUri);
      if (u.pathname !== redirect.pathname) {
        res.writeHead(404).end();
        return;
      }
      const finish = (code, html, err, result) => {
        res.writeHead(code, { "Content-Type": "text/html; charset=utf-8" }).end(html);
        server.close();
        clearTimeout(timer);
        pendingLogin = null;
        err ? reject(err) : resolve(result);
      };
      if (u.searchParams.get("state") !== state) return finish(400, "State mismatch. Close this tab and try again.", new Error("OAuth state mismatch"));
      if (u.searchParams.get("error"))
        return finish(400, `LinkedIn returned: ${u.searchParams.get("error_description") || u.searchParams.get("error")}`, new Error(u.searchParams.get("error")));
      try {
        const tokRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: u.searchParams.get("code"),
            redirect_uri: config.redirectUri,
            client_id: config.clientId,
            client_secret: config.clientSecret,
          }),
        });
        const tok = await tokRes.json();
        if (!tokRes.ok) throw new Error(`Token exchange failed: ${tokRes.status} ${JSON.stringify(tok)}`);

        const meRes = await fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${tok.access_token}` } });
        const me = await meRes.json();
        if (!meRes.ok) throw new Error(`userinfo failed: ${meRes.status} ${JSON.stringify(me)}`);

        const saved = {
          access_token: tok.access_token,
          expires_at: Date.now() + (tok.expires_in || 0) * 1000,
          scope: tok.scope,
          person_urn: `urn:li:person:${me.sub}`,
          name: me.name,
        };
        saveToken(saved);
        finish(200, `<h2>LinkedIn connected as ${me.name}.</h2><p>You can close this tab.</p>`, null, tokenStatus());
      } catch (e) {
        finish(500, `Login failed: ${String(e.message || e)}`, e);
      }
    });
    const timer = setTimeout(() => {
      server.close();
      pendingLogin = null;
      reject(new Error("Login timed out after 5 minutes."));
    }, 5 * 60_000);
    server.on("error", (e) => {
      clearTimeout(timer);
      pendingLogin = null;
      reject(e);
    });
    server.listen(Number(redirect.port || 80), redirect.hostname === "localhost" ? "127.0.0.1" : redirect.hostname, () => {
      onUrl?.(authUrl);
      if (open) openInBrowser(authUrl);
    });
  });
  return pendingLogin;
}

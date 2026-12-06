#!/usr/bin/env node
// Registers this server in the Claude desktop app config (macOS / Windows / Linux).
// Makes a backup first and only adds/updates the "linkedin" entry; other servers are kept.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const home = os.homedir();
const cfgPath =
  process.platform === "darwin" ? path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json") :
  process.platform === "win32" ? path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json") :
  path.join(home, ".config", "Claude", "claude_desktop_config.json");

const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "index.js");

let cfg = {};
if (fs.existsSync(cfgPath)) {
  const raw = fs.readFileSync(cfgPath, "utf8");
  try { cfg = raw.trim() ? JSON.parse(raw) : {}; }
  catch (e) { console.error(`Can't parse ${cfgPath}: ${e.message}\nFix the JSON or send it to Claude, nothing was changed.`); process.exit(1); }
  const backup = cfgPath + ".bak-" + new Date().toISOString().replace(/[:.]/g, "-");
  fs.copyFileSync(cfgPath, backup);
  console.log("Backup saved:", backup);
} else {
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
}

cfg.mcpServers ||= {};
cfg.mcpServers.linkedin = { command: process.execPath, args: [entry] };
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");

console.log("Updated:", cfgPath);
console.log("linkedin ->", JSON.stringify(cfg.mcpServers.linkedin));
console.log("Other MCP servers kept:", Object.keys(cfg.mcpServers).filter((k) => k !== "linkedin").join(", ") || "(none)");
console.log("\nNow quit Claude completely (Cmd+Q) and open it again.");

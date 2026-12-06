#!/usr/bin/env node
// Small CLI for setup and testing:  npm run login | npm run whoami | npm run post -- "text" [/path/img.png]
import { login, tokenStatus } from "./auth.js";
import { createPost } from "./linkedin.js";

const [cmd, ...args] = process.argv.slice(2);

try {
  if (cmd === "login") {
    console.log("Opening LinkedIn in your browser… approve access, then come back here.");
    const s = await login({ onUrl: (u) => console.log("If the browser didn't open, go to:\n" + u) });
    console.log(`Connected as ${s.name}. Token valid for ${s.daysLeft} days.`);
  } else if (cmd === "check") {
    const { config } = await import("./config.js");
    const s = config.clientSecret;
    console.log({
      clientId: config.clientId,
      clientIdLength: config.clientId.length,
      secretLength: s.length,
      secretStartsWith: s.slice(0, 4) + "…",
      secretHasSpacesOrQuotes: /[\s"'`]/.test(s),
      secretLooksMasked: /^[•*.]+$/.test(s),
      redirectUri: config.redirectUri,
    });
  } else if (cmd === "whoami") {
    console.log(tokenStatus());
  } else if (cmd === "post") {
    const [text, image] = args;
    if (!text) throw new Error('Usage: npm run post -- "text" [/path/to/image.png]');
    console.log(await createPost({ text, imagePath: image, dryRun: process.env.DRY_RUN === "1" }));
  } else {
    console.log("Commands: login | whoami | check | post");
  }
  process.exit(0);
} catch (e) {
  console.error(String(e.message || e));
  process.exit(1);
}

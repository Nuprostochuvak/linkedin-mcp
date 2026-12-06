import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { getAccessToken } from "./auth.js";

const API = "https://api.linkedin.com/rest";

function headers(token, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    "LinkedIn-Version": config.apiVersion,
    "X-Restli-Protocol-Version": "2.0.0",
    ...extra,
  };
}

// encodeURIComponent leaves ( ) as-is; LinkedIn rejects composite URNs in paths unless they are encoded.
export const encUrn = (u) => encodeURIComponent(u).replace(/\(/g, "%28").replace(/\)/g, "%29");

async function call(method, url, { token, body, raw, extraHeaders } = {}) {
  const res = await fetch(url, {
    method,
    headers: headers(token, body !== undefined && !raw ? { "Content-Type": "application/json", ...extraHeaders } : extraHeaders),
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) {
    const hint =
      res.status === 401 ? " (token expired or revoked: run linkedin_login)" :
      res.status === 426 || /version/i.test(text) ? ` (check LINKEDIN_VERSION, now ${config.apiVersion})` :
      res.status === 403 ? " (app lacks permission, or the author limited comments)" : "";
    throw new Error(`LinkedIn API ${method} ${url} -> ${res.status}${hint}: ${text.slice(0, 500)}`);
  }
  return { status: res.status, headers: res.headers, json };
}

/* ---------------- URL / URN helpers ---------------- */

/** Accepts a LinkedIn post URL or URN and returns a post URN (activity/share/ugcPost). */
export function toPostUrn(input) {
  const s = decodeURIComponent(String(input).trim());
  let m = s.match(/urn:li:(activity|share|ugcPost):\d+/);
  if (m) return m[0];
  m = s.match(/activity[-:](\d{10,})/); // https://www.linkedin.com/posts/name_slug-activity-7534...-AbCd
  if (m) return `urn:li:activity:${m[1]}`;
  throw new Error(`Can't find a post id in: ${input}. Paste the post link (Copy link to post) or its urn:li:activity:… URN.`);
}

/** Accepts a comment URL (with commentUrn=…) or a comment URN, returns { commentUrn, postUrn }. */
export function toCommentUrn(input) {
  const s = decodeURIComponent(String(input).trim());
  let m = s.match(/urn:li:comment:\((?:urn:li:)?(activity|share|ugcPost):(\d+),(\d+)\)/);
  if (!m) throw new Error(`Can't find a comment id in: ${input}. Use "Copy link to comment" on LinkedIn.`);
  const postUrn = `urn:li:${m[1]}:${m[2]}`;
  return { postUrn, commentUrn: `urn:li:comment:(${postUrn},${m[3]})` };
}

export function postUrlFromUrn(urn) {
  return `https://www.linkedin.com/feed/update/${urn}/`;
}

/* ---------------- Little Text Format ---------------- */
// Post commentary uses LinkedIn's "little text format": reserved characters must be escaped,
// and hashtags are written as {hashtag|\#|tag} so they stay clickable.
const RESERVED = /[\\|{}@\[\]()<>#*_~]/g;
export function toLittleText(text) {
  const parts = [];
  const re = /#([\p{L}\p{N}_]+)/gu;
  let last = 0, m;
  while ((m = re.exec(text))) {
    parts.push(text.slice(last, m.index).replace(RESERVED, (c) => "\\" + c));
    parts.push(`{hashtag|\\#|${m[1]}}`);
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last).replace(RESERVED, (c) => "\\" + c));
  return parts.join("");
}

/* ---------------- Actions ---------------- */

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif" };

export async function uploadImage(filePath) {
  const t = getAccessToken();
  const abs = path.resolve(filePath.replace(/^~(?=\/)/, process.env.HOME || ""));
  if (!fs.existsSync(abs)) throw new Error(`Image not found: ${abs}`);
  const ext = path.extname(abs).toLowerCase();
  if (!MIME[ext]) throw new Error(`Unsupported image type ${ext}. Use PNG, JPG or GIF.`);
  const size = fs.statSync(abs).size;
  if (size > 36 * 1024 * 1024) throw new Error(`Image is ${(size / 1e6).toFixed(1)} MB; please keep images under 36 MB.`);

  const init = await call("POST", `${API}/images?action=initializeUpload`, {
    token: t.access_token,
    body: { initializeUploadRequest: { owner: t.person_urn } },
  });
  const { uploadUrl, image } = init.json.value;
  const put = await fetch(uploadUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${t.access_token}`, "Content-Type": MIME[ext] },
    body: fs.readFileSync(abs),
  });
  if (!put.ok) throw new Error(`Image upload failed: ${put.status} ${await put.text()}`);
  return image; // urn:li:image:...
}

export async function createPost({ text, imagePath, imageAlt, visibility = "PUBLIC", dryRun = false }) {
  if (!text || !text.trim()) throw new Error("Post text is empty.");
  if (text.length > 3000) throw new Error(`Post is ${text.length} characters; LinkedIn's limit is 3000.`);
  const t = getAccessToken();
  const body = {
    author: t.person_urn,
    commentary: toLittleText(text),
    visibility,
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };
  if (dryRun) return { dryRun: true, wouldPost: body, image: imagePath || null };
  if (imagePath) {
    const imageUrn = await uploadImage(imagePath);
    body.content = { media: { id: imageUrn, ...(imageAlt ? { altText: imageAlt } : {}) } };
  }
  const r = await call("POST", `${API}/posts`, { token: t.access_token, body });
  const urn = r.headers.get("x-restli-id") || r.headers.get("x-linkedin-id");
  return { urn, url: urn ? postUrlFromUrn(urn) : null };
}

export async function deletePost({ post }) {
  const t = getAccessToken();
  const urn = toPostUrn(post);
  await call("DELETE", `${API}/posts/${encUrn(urn)}`, { token: t.access_token });
  return { deleted: urn };
}

/* ---------------- Doctor ---------------- */
// Probes what this app + token can actually do. Read-only: nothing is published.
async function probe(name, method, url, token, body) {
  try {
    const r = await call(method, url, { token, body });
    return { check: name, ok: true, status: r.status };
  } catch (e) {
    const msg = String(e.message);
    const status = Number((msg.match(/-> (\d{3})/) || [])[1]) || null;
    const code = (msg.match(/"code":"([A-Z_]+)"/) || [])[1];
    const perm = (msg.match(/access: ([\w.]+)/) || [])[1];
    return { check: name, ok: false, status, code, permission: perm };
  }
}

export async function doctor({ post } = {}) {
  const t = getAccessToken();
  const tok = t.access_token;
  const out = { person: t.person_urn, apiVersion: config.apiVersion, expiresInDays: Math.floor((t.expires_at - Date.now()) / 864e5), checks: [] };
  const ui = await fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${tok}` } });
  out.checks.push({ check: "OpenID userinfo (profile)", ok: ui.ok, status: ui.status });
  // Registers an upload slot but publishes nothing.
  out.checks.push(await probe("Image upload init (needed for image posts)", "POST", `${API}/images?action=initializeUpload`, tok, { initializeUploadRequest: { owner: t.person_urn } }));
  if (post) {
    const urn = toPostUrn(post);
    out.checks.push(await probe("Read comments on a post", "GET", `${API}/socialActions/${encUrn(urn)}/comments`, tok));
    out.checks.push(await probe("Read reactions on a post", "GET", `${API}/reactions/(entity:${encUrn(urn)})?q=entity`, tok));
    out.checks.push(await probe("Read post social metadata", "GET", `${API}/socialMetadata/${encUrn(urn)}`, tok));
  } else {
    out.note = "Pass any post link as 'post' to also probe the read endpoints (comments, reactions, metadata).";
  }
  out.knownLimits = "Self-serve apps (Share on LinkedIn) can create and delete your own posts. Writing comments, replies and reactions returned 403 partnerApi* in our tests (Dec 2026), as did reading comments and social metadata. Reading reactions on a post returned 200.";
  return out;
}

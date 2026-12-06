import { config } from "./config.js";

const API = "https://dev.to/api";

function key() {
  if (!config.devtoKey) throw new Error("DEVTO_API_KEY is not set. Add it to .env (dev.to → Settings → Extensions → DEV Community API Keys).");
  return config.devtoKey;
}

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { "api-key": key(), "Content-Type": "application/json", Accept: "application/vnd.forem.api-v1+json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`dev.to ${method} ${path} -> ${res.status}: ${text.slice(0, 400)}`);
  return json;
}

/** Creates an article. Draft by default: published=true makes it public. */
export async function createArticle({ title, markdown, tags = [], published = false, canonicalUrl, coverImage, description, series }) {
  if (!title || !markdown) throw new Error("title and markdown are required.");
  if (tags.length > 4) throw new Error("dev.to allows at most 4 tags.");
  const article = { title, body_markdown: markdown, published, tags: tags.map((t) => t.replace(/[^a-z0-9]/gi, "").toLowerCase()) };
  if (canonicalUrl) article.canonical_url = canonicalUrl;
  if (coverImage) article.main_image = coverImage;
  if (description) article.description = description;
  if (series) article.series = series;
  const r = await call("POST", "/articles", { article });
  return { id: r.id, url: r.url, published: r.published, editUrl: `https://dev.to/dashboard` };
}

export async function updateArticle({ id, ...fields }) {
  const article = {};
  if (fields.title) article.title = fields.title;
  if (fields.markdown) article.body_markdown = fields.markdown;
  if (fields.published !== undefined) article.published = fields.published;
  if (fields.tags) article.tags = fields.tags;
  const r = await call("PUT", `/articles/${id}`, { article });
  return { id: r.id, url: r.url, published: r.published };
}

export async function myArticles({ includeDrafts = true } = {}) {
  const r = await call("GET", includeDrafts ? "/articles/me/all?per_page=30" : "/articles/me/published?per_page=30");
  return r.map((a) => ({ id: a.id, title: a.title, published: a.published, url: a.url, views: a.page_views_count, reactions: a.public_reactions_count, comments: a.comments_count }));
}

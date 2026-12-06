#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { login, tokenStatus } from "./auth.js";
import { createPost, deletePost, doctor } from "./linkedin.js";
import { createArticle, updateArticle, myArticles } from "./devto.js";

const server = new McpServer({ name: "linkedin-mcp", version: "0.3.0" });

const ok = (obj) => ({ content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: "text", text: String(e?.message || e) }] });
const wrap = (fn) => async (args) => { try { return ok(await fn(args)); } catch (e) { return fail(e); } };

const PUBLIC_NOTE = "Publishes publicly under the user's own name. Only call after the user has approved this exact text.";

server.tool(
  "linkedin_auth_status",
  "Check whether the LinkedIn account is connected and how many days the token has left.",
  {},
  wrap(async () => tokenStatus())
);

server.tool(
  "linkedin_login",
  "Connect (or reconnect) the LinkedIn account. Opens LinkedIn's consent page in the user's browser and waits up to 5 minutes for them to approve.",
  {},
  wrap(async () => {
    let url;
    const status = await login({ onUrl: (u) => (url = u) });
    return { connected: true, ...status, authUrl: url };
  })
);

server.tool(
  "linkedin_create_post",
  `Create a LinkedIn post on the user's profile, optionally with one image from a local file. Hashtags (#tag) stay clickable. ${PUBLIC_NOTE}`,
  {
    text: z.string().describe("Post text, up to 3000 characters. Plain text; line breaks are kept."),
    image_path: z.string().optional().describe("Absolute path to a PNG/JPG/GIF on this computer, e.g. /Users/me/Downloads/post.png"),
    image_alt: z.string().optional().describe("Alt text for the image (accessibility)."),
    visibility: z.enum(["PUBLIC", "CONNECTIONS"]).default("PUBLIC"),
    dry_run: z.boolean().default(false).describe("Validate and return the request without publishing."),
  },
  wrap(({ text, image_path, image_alt, visibility, dry_run }) =>
    createPost({ text, imagePath: image_path, imageAlt: image_alt, visibility, dryRun: dry_run }))
);

server.tool(
  "linkedin_delete_post",
  "Delete one of the user's own posts (link or URN). Irreversible: only call when the user explicitly asks to delete that post.",
  { post: z.string() },
  wrap(({ post }) => deletePost({ post }))
);

server.tool(
  "linkedin_doctor",
  "Read-only diagnostics: shows what this LinkedIn app and token can actually do (token, image upload, and, if a post link is given, the read endpoints). Publishes nothing.",
  { post: z.string().optional().describe("Optional post link or URN to probe read endpoints against.") },
  wrap(({ post }) => doctor({ post }))
);

server.tool(
  "devto_create_article",
  "Create an article on dev.to. Saved as a DRAFT unless published=true. Only set published=true after the user approved the final text.",
  {
    title: z.string(),
    markdown: z.string().describe("Article body in Markdown."),
    tags: z.array(z.string()).max(4).default([]),
    published: z.boolean().default(false),
    canonical_url: z.string().optional(),
    cover_image: z.string().optional().describe("Public URL of a cover image."),
    description: z.string().optional(),
    series: z.string().optional(),
  },
  wrap(({ title, markdown, tags, published, canonical_url, cover_image, description, series }) =>
    createArticle({ title, markdown, tags, published, canonicalUrl: canonical_url, coverImage: cover_image, description, series }))
);

server.tool(
  "devto_update_article",
  "Update a dev.to article by id (text, tags, or publish a draft). Publishing makes it public: only after the user approved it.",
  {
    id: z.number(),
    title: z.string().optional(),
    markdown: z.string().optional(),
    tags: z.array(z.string()).max(4).optional(),
    published: z.boolean().optional(),
  },
  wrap((args) => updateArticle(args))
);

server.tool(
  "devto_my_articles",
  "List the user's dev.to articles (drafts included) with views, reactions and comments.",
  { include_drafts: z.boolean().default(true) },
  wrap(({ include_drafts }) => myArticles({ includeDrafts: include_drafts }))
);

await server.connect(new StdioServerTransport());

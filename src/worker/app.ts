// modsmith's remote MCP server for claude.ai, as a Cloudflare Worker fetch
// handler. index.ts wires it to the bundled assets and the bindings; tests
// call createWorker directly with a fake fetch and limiter.
//
// What it serves, over Streamable HTTP at /mcp (stateless, JSON responses):
// the knowledge tools and the read-only catalog and source tools, with their
// MCP App views as ui:// resources. Nothing that needs the user's machine
// (scaffold_mod, validate_mod, api_lookup, api_drift) and nothing that needs
// a GitHub token (github_status, github_login, find_capability).
//
// It is public, so:
//   - every tools/call counts against a per-client-IP limit (the RATE_LIMITER
//     binding); past it the answer is a 429 with Retry-After;
//   - every request out goes through Net: the host allowlist, claudemod.com's
//     robots.txt (never /api/, /auth/, /admin, on every redirect hop), a
//     per-host gap and a cache. Net, the catalog and the knowledge library live
//     as long as the isolate, so the cache and the gap hold across requests;
//     claudemod.com pages are also kept in the Cache API for 10 minutes;
//   - GitHub is called without a token: 60 requests an hour for the Worker's
//     address. A refused request says so.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Library } from "@helms-ai/okf";

import shippedManifest from "../api/manifest.json" with { type: "json" };
import type { ApiNames } from "../server/api/types.ts";
import { Catalog } from "../server/catalog/client.ts";
import { createCoreServer } from "../server/core.ts";
import { GitHub } from "../server/github/client.ts";
import { type RatingSource, UNRATED } from "../server/kb/rating.ts";
import { type Fetch, Net } from "../server/net.ts";
import { SHIPPED_CAPABILITIES } from "../server/views/capabilities.ts";
import { REMOTE_VIEW_SPECS } from "../server/views/register.ts";
import { type KbData, libraryFromData } from "./kb-data.ts";

/** The tools the Worker serves, in tools/list order. */
export const REMOTE_TOOLS = [
  "kb_search",
  "kb_read",
  "find_similar",
  "mod_source",
  "search_mods",
  "get_mod",
  "browse_new",
  "compare_mods",
  "capability_matrix",
  "extract_technique",
] as const;

/** The local server's tools the Worker leaves out, and why, for the answer to a call by name. */
export const LOCAL_ONLY_TOOLS: Record<string, string> = {
  scaffold_mod: "writes a new mod into a folder on your machine",
  validate_mod: "runs claude plugin validate and test on your machine",
  api_lookup: "reads the mod types of the Claude Code installed on your machine",
  api_drift: "compares the mod types of the Claude Code installed on your machine with modsmith's knowledge",
  find_capability: "uses GitHub code search, which needs your GitHub token",
  github_status: "checks your GitHub sign-in",
  github_login: "signs you in to GitHub and saves the token on your machine",
};

export const REMOTE_INSTRUCTIONS =
  "modsmith (remote): knowledge and community-catalog tools for building Claude Code mods (the hooks-module plugins that change Claude Code's own interface and behaviour). Not for MCP Apps. Knowledge: kb_search then kb_read; every answer carries a source tier (T1 engine types … T5 social posts) and a stability, and a T4/T5, fragile or undocumented fact is a lead to check, not a fact. Community: search_mods, get_mod, browse_new, compare_mods and find_similar read claudemod.com (never its /api/); capability_matrix shows which listed mods use which $ nouns and events. Reuse: mod_source reads a mod's code at a commit; extract_technique copies it under an attribution header with the license, which you keep when pasting. This server cannot reach the user's machine and has no GitHub token: GitHub allows it 60 requests an hour, shared by everyone who uses it. Starting and checking a mod (scaffold_mod, validate_mod), the live mod types (api_lookup, api_drift) and GitHub code search (find_capability) need the modsmith plugin in Claude Code. modsmith never explains how to get around permission prompts, safety hooks, approval checks or the auto-mode classifier.";

/** Added to a GitHub 403 or 429: the Worker has no token. */
export const REMOTE_LIMIT_NOTE =
  "This server calls GitHub without a token. GitHub allows it 60 requests an hour, shared by everyone who uses it, and that limit is probably used up. Try again later, or use the modsmith plugin in Claude Code with your own GitHub token.";

export const HOME_TEXT = [
  "modsmith remote MCP server",
  "",
  "Knowledge and community-catalog tools for building Claude Code mods, for claude.ai.",
  "Add this server's /mcp address as a custom connector in claude.ai.",
  "",
  `Tools: ${REMOTE_TOOLS.join(", ")}.`,
  "",
  "It reads claudemod.com (never its /api/, /auth/ or /admin) and public GitHub repositories without a token.",
  "Each address may make 120 tool calls a minute.",
  "Tools that need your machine or a GitHub token are in the modsmith plugin for Claude Code: https://github.com/ryanhelms/modsmith",
  "",
].join("\n");

/** The Workers Rate Limiting binding, as much of it as the Worker uses. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface WorkerEnv {
  RATE_LIMITER?: RateLimiter;
}

export interface WorkerOptions {
  /** dist/apps/mods.html, the single-file app every view draws from. */
  viewHtml: string;
  /** The knowledge data, or how to get it: parsed on the first call that needs it. */
  kb: KbData | (() => KbData);
  version: string;
  /** Tests pass a fake; the Worker uses the platform fetch. */
  fetch?: Fetch;
  /** Overrides env.RATE_LIMITER; null turns the limit off. */
  limiter?: RateLimiter | null;
  /** The Cache API cache for claudemod.com pages; null or absent for none. */
  cache?: () => Cache | null;
  /** Passed to Net; tests set 0. */
  minGapMs?: number;
  now?: () => Date;
}

export interface WorkerHandler {
  fetch(request: Request, env?: WorkerEnv): Promise<Response>;
}

/** The largest request body read, as the SDK's transport allows by default. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** How long the Cache API keeps a claudemod.com page, in seconds. */
const PAGE_TTL_S = 600;

/** A fetch that keeps claudemod.com pages in the Cache API, so isolates share them. Net still checks every URL first. */
export function cachingFetch(base: Fetch, cache: () => Cache | null): Fetch {
  return async (url, init) => {
    const c = cache();
    if (!c || (init?.method ?? "GET") !== "GET" || !url.startsWith("https://www.claudemod.com/")) return base(url, init);
    const key = new Request(url);
    const hit = await c.match(key);
    if (hit) return hit;
    const res = await base(url, init);
    if (res.status === 200) {
      const headers = new Headers(res.headers);
      headers.set("Cache-Control", `public, max-age=${PAGE_TTL_S}`);
      headers.delete("Set-Cookie");
      await c.put(key, new Response(await res.clone().arrayBuffer(), { status: 200, headers }));
    }
    return res;
  };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

/** The JSON-RPC messages in a POST body: one, or a batch. */
const messagesOf = (body: unknown): Record<string, unknown>[] =>
  (Array.isArray(body) ? body : [body]).filter((m): m is Record<string, unknown> => typeof m === "object" && m !== null);

export function createWorker(options: WorkerOptions): WorkerHandler {
  const now = options.now ?? (() => new Date());
  const base: Fetch = options.fetch ?? ((url, init) => fetch(url, init));
  const net = new Net({
    fetch: options.cache ? cachingFetch(base, options.cache) : base,
    now: () => now().getTime(),
    ...(options.minGapMs !== undefined ? { minGapMs: options.minGapMs } : {}),
  });
  const catalog = new Catalog(net, { now: () => now().getTime() });
  const github = new GitHub(net, { token: async () => null }, { limitNote: REMOTE_LIMIT_NOTE });

  let data: KbData | null = null;
  const kbData = (): KbData => (data ??= typeof options.kb === "function" ? options.kb() : options.kb);
  let library: Library | null = null;
  const kb = { library: async (): Promise<Library> => (library ??= libraryFromData(kbData())) };
  const ratings: RatingSource = { of: async (c) => kbData().ratings[c.id] ?? UNRATED };

  const viewHtml = { text: options.viewHtml };
  const server = (): McpServer =>
    createCoreServer({
      version: options.version,
      instructions: REMOTE_INSTRUCTIONS,
      kb,
      ratings,
      catalog,
      github,
      auth: null,
      manifest: shippedManifest as ApiNames,
      types: async () => null,
      capabilities: SHIPPED_CAPABILITIES,
      now,
      viewHtml,
      views: REMOTE_VIEW_SPECS,
      codeSearch: false,
    });

  return {
    async fetch(request, env = {}) {
      const url = new URL(request.url);
      if (url.pathname === "/" && (request.method === "GET" || request.method === "HEAD")) {
        return new Response(request.method === "HEAD" ? null : HOME_TEXT, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
      if (url.pathname !== "/mcp") return new Response("Not found. The MCP endpoint is /mcp.\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      // Stateless: no session, so no stream to open with GET and none to end with DELETE.
      if (request.method !== "POST") {
        return json(405, { jsonrpc: "2.0", error: { code: -32000, message: "This server is stateless: send JSON-RPC with POST." }, id: null }, { Allow: "POST" });
      }

      if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
        return json(413, { jsonrpc: "2.0", error: { code: -32000, message: "The request body is too large." }, id: null });
      }
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return json(400, { jsonrpc: "2.0", error: { code: -32700, message: "The request body is not JSON." }, id: null });
      }
      const messages = messagesOf(body);

      // A call to a tool only the local plugin has gets a plain answer, not "tool not found".
      for (const m of messages) {
        const name = m["method"] === "tools/call" ? (m["params"] as { name?: unknown } | undefined)?.name : undefined;
        if (typeof name === "string" && name in LOCAL_ONLY_TOOLS && messages.length === 1) {
          return json(200, {
            jsonrpc: "2.0",
            id: m["id"] ?? null,
            result: {
              isError: true,
              content: [{ type: "text", text: `${name} is not on this remote server: it ${LOCAL_ONLY_TOOLS[name]}. Use it from the modsmith plugin in Claude Code.` }],
            },
          });
        }
      }

      // Only tool calls make the Worker fetch anything, so only they count.
      // Each call in a batch counts, so a batch cannot spend one token on many calls.
      const calls = messages.filter((m) => m["method"] === "tools/call").length;
      const limiter = options.limiter !== undefined ? options.limiter : (env.RATE_LIMITER ?? null);
      if (calls > 0 && limiter) {
        const key = request.headers.get("cf-connecting-ip") ?? "unknown";
        let success = true;
        for (let i = 0; i < calls && success; i++) success = (await limiter.limit({ key })).success;
        if (!success) {
          const id = messages.length === 1 ? (messages[0]!["id"] ?? null) : null;
          return json(
            429,
            { jsonrpc: "2.0", error: { code: -32000, message: "Too many requests: this server allows 120 tool calls a minute from one address. Wait a minute and try again." }, id },
            { "Retry-After": "60" },
          );
        }
      }

      // No sessionIdGenerator: stateless, one server and transport per request.
      const mcp = server();
      const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
      await mcp.connect(transport);
      try {
        return await transport.handleRequest(request, { parsedBody: body });
      } finally {
        await mcp.close();
      }
    },
  };
}

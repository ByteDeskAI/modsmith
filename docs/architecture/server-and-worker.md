---
type: Architecture
title: Server & Worker Architecture
description: Runtime-neutral MCP core shared between the local stdio plugin server and the public Cloudflare Worker serving read-only tools to claude.ai.
status: stable
tags: [architecture, mcp, cloudflare-worker, build, streamable-http]
generated:
  by: process:code-to-docs-audit
  at: "2026-12-12T20:25:00Z"
stale_after: "2027-06-12T20:25:00Z"
---

# Server & Worker Architecture

Modsmith splits its MCP server into a runtime-neutral core (`src/server/core.ts`) shared by two deployments: a **local stdio server** bundled inside the plugin and a **remote Cloudflare Worker** serving `claude.ai` over Streamable HTTP.

## Shared Core (`src/server/core.ts`)

`createCoreServer` registers all tools and MCP App views that require no local filesystem, child processes, or saved credentials:

- Knowledge tools (`kb_search`, `kb_read`) backed by `@helms-ai/okf`
- Catalog discovery (`find_similar`, `search_mods`, `get_mod`, `browse_new`, `compare_mods`, `capability_matrix`)
- Source inspection & attribution (`mod_source`, `extract_technique`)
- Interactive view registration via `@helms-ai/mcp-kit/apps` (`src/server/views/register.ts`)

Nothing imported by `core.ts` may import `node:fs`, `node:child_process`, or macOS Keychain helpers (verified in `test/worker.spec.ts`), allowing the Worker bundle to run cleanly on Cloudflare Workers.

## Local Stdio Server (`src/server/server.ts`)

Launched by `.mcp.json` via `node ${CLAUDE_PLUGIN_ROOT}/dist/server.mjs`, the local server wraps `createCoreServer` and adds machine-local and authenticated capabilities:

- **Filesystem OKF Knowledge Base** — Reads `knowledge/` and the prebuilt `dist/kb-index.json` alongside frontmatter ratings (`src/server/kb/ratings.ts`).
- **Live Build Types** — Locates the installed Claude Code `claude-code.d.ts` (`src/server/api/types.ts`) and registers `api_lookup` and `api_drift`.
- **GitHub Auth & Code Search** — Resolves tokens through `GitHubAuth` (`src/server/github/auth.ts`) and registers `github_status`, `github_login`, and `find_capability`.
- **Mod Authoring Commands** — Registers `scaffold_mod` and `validate_mod` (`src/server/tools/dev.ts`), invoking `claude plugin validate --strict` and `claude plugin test`.

## Remote Cloudflare Worker (`src/worker/`)

Configured in root `wrangler.jsonc` (`name: "modsmith-mcp"`, `main: "src/worker/index.ts"`, `compatibility_flags: ["nodejs_compat"]`), the Worker serves Modsmith's read-only tools to `claude.ai` custom connectors over stateless JSON-RPC Streamable HTTP (`WebStandardStreamableHTTPServerTransport` with `enableJsonResponse: true`):

- `GET /` or `HEAD /` — Returns a plain-text overview listing exposed tools, rate limits, and link to the plugin repository.
- `POST /mcp` — Handles stateless JSON-RPC requests (4 MB max body; `GET` and `DELETE` return HTTP `405` with `Allow: POST`).
- **Bundled Knowledge Data** — Loads `dist-worker/kb.txt` and `dist/apps/mods.html` as Wrangler `Text` modules so zero disk I/O is needed at runtime.
- **Friendly Local-Only Refusals** — Calling any of the 7 local-only tools on `/mcp` returns a structured JSON-RPC error explaining why it requires the local Claude Code plugin rather than a generic "tool not found" error.
- **Caching & Rate Limits**:
  - Per-client-IP rate limit (`cf-connecting-ip`) via Cloudflare's `RATE_LIMITER` binding (`namespace_id: "8001"`): **120 `tools/call` requests per 60 seconds** (each call inside a JSON-RPC batch counts individually). Exceeding the limit returns HTTP `429` with `Retry-After: 60`.
  - `www.claudemod.com` `GET` responses are cached in the Cloudflare Cache API for **10 minutes (`600s`)** alongside `Net`'s isolate-scoped cache.
  - Outbound GitHub requests run unauthenticated (60 requests/hour shared across the Worker); HTTP `403`/`429` responses append a clear explanation pointing to the local plugin.

### Local vs. Remote Tool Availability

| Scope | Tools |
| :--- | :--- |
| **Both Local & Remote Worker (10 tools)** | `kb_search`, `kb_read`, `search_mods`, `get_mod`, `browse_new`, `compare_mods`, `find_similar`, `capability_matrix`, `mod_source`, `extract_technique` (plus their 6 remote MCP App view URIs) |
| **Local Plugin Only (7 tools)** | `api_lookup`, `api_drift`, `scaffold_mod`, `validate_mod`, `find_capability`, `github_status`, `github_login` (plus the 3 local MCP App view URIs) |

## Build Pipeline & View Budget (`build.mjs`)

`npm run build` runs `build.mjs` and outputs three artifacts under `dist/` (never committed to Git; built by CI and `vendor.yml`):

1. `dist/apps/mods.html` — Single-file Vite + `vite-plugin-singlefile` React app serving all 9 `ui://mods/<view>/v1` views. Verified against `src/apps/view-budget.json` (**768 KB raw / 210 KB gzipped** maximum), valid `<!doctype html>`, `<html lang>`, `<title>`, and zero external `<script src>`, `<link rel="stylesheet">`, or remote CSS `@import` URLs.
2. `dist/server.mjs` — Bundled ESM stdio MCP server (`esbuild`, `target: "node22"`, injecting `__MODSMITH_VERSION__` from `.claude-plugin/plugin.json`).
3. `dist/kb-index.json` — Prebuilt OKF search index generated from `knowledge/` via `@helms-ai/okf`.

Running `npm run build:worker` passes `--worker` to `build.mjs`, additionally writing `dist-worker/kb.txt` (concepts, folder descriptions, search index, and ratings) and dry-run bundling the Worker with `wrangler deploy --dry-run --outdir dist-worker/bundle`. Run locally at `http://127.0.0.1:8787/mcp` with `npm run dev:worker`.

## Related Documentation

- See all 17 tool schemas and 9 view URIs in [MCP Tools & Views](../reference/mcp-tools-and-views.md).
- Inspect `Net` host allowlists, robots.txt guards, and GitHub auth in [GitHub Auth & Security](../reference/github-auth-and-security.md).
- Explore how skills and agents use these servers in [Skills, Agents & Knowledge Base](skills-and-agents.md).
- Verify build scripts and tests in [Testing, Evals & Maintenance](../development/testing-and-evals.md).

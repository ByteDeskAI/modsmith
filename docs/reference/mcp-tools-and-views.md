---
type: Reference
title: MCP Tools & Views
description: Complete schema reference for all 17 modsmith MCP tools, starter scaffold templates, live types discovery, and 9 interactive MCP App view URIs.
status: stable
tags: [reference, mcp, tools, views, scaffold, api-lookup]
generated:
  by: process:code-to-docs-audit
  at: "2026-12-15T14:00:00Z"
stale_after: "2027-06-15T14:00:00Z"
---

# MCP Tools & Views

The `modsmith` MCP server exposes **17 tools** across 6 groups in local stdio mode (`dist/server.mjs`), and **10 read-only tools** on the remote Cloudflare Worker (`src/worker/`). Nine tools also attach an interactive **MCP App view** while always returning a complete structured text summary for hosts that do not render views.

## Knowledge Tools

| Tool | Inputs | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `kb_search` | `query` (required), `folder?` (`anatomy`, `events`, `api`, `ui`, `look`, `state`, `community`, `testing`, `sharing`, `versions`, `sources`), `limit?` (`1`–`20`, default `8`) | Local & Remote | Searches the shipped OKF `knowledge/` bundle; each hit prints its tier (`T1`–`T5`), stability, `verified_on` build, and a lead notice for `T4`/`T5`/`fragile`/`undocumented` entries. Locally, when a live types file is found, it also says once how many hits were checked on an older build than the installed one. |
| `kb_read` | `id` (required, e.g. `"api/audio"`), `from_line?` (`>= 1`) | Local & Remote | Reads one concept with its rating header, sources, and incoming/outgoing links, paginated by `from_line`. Locally, when a live types file is found, it notes a concept checked on an older build than the installed one. |

## Live API Tools

| Tool | Inputs | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `api_lookup` | `name` (required: `$.noun.method`, `$.noun`, an event like `"tool.call"`, a type exported or not like `"McpConnectResult"`, a member path like `"RenderPropsOf.Pane"`, a hooks-module global like `"structuredClone"`, or a `claude-code/testing` name like `"mock"`) | Local only | Reads the declaration and doc comment directly from your installed Claude Code types (`T1`), lists all methods for a noun, and marks items added or removed since `src/api/manifest.json`. A type over 40 lines is cut, with the member paths to ask for. For a common host global a hooks module lacks (`"setTimeout"`), it says so. |
| `api_drift` | *(none)* | Local only | Compares your installed build's `$` nouns, methods, events, and top-level types (exported or not) against `src/api/manifest.json` (`2.1.337`). The text answer gives full counts and up to 60 names per list; the view shows as many as fit and the counts of the rest. |

### Live Types Discovery Order (`src/server/api/types.ts`)

`api_lookup` and `api_drift` locate `claude-code.d.ts` automatically on each call without shipping Anthropic's file:

1. `MODSMITH_TYPES_FILE` environment variable (direct file override).
2. `<tmp>/claude-<uid>/bundled-skills/<build>/<hash>/plugin-authoring/types/claude-code.d.ts` (matching `claude --version` first, else the newest build).
3. `<folder>/.claude-plugin/types/claude-code/index.d.ts` in each `CLAUDE_CODE_PLUGIN_DIRS` folder. The variable is read from the process environment, else from the `env` block of `~/.claude/settings.json`. A leading `~/` or `~\` means the home folder.
4. `~/.claude/dev-mods/<session>/<mod>/.claude-plugin/types/claude-code/index.d.ts`.

The build comes from the file's first line (`// Written by Claude Code <build>.`), else its folder, else `claude --version`. When the types build and the `claude` on PATH differ, both tools say so. Types files with CRLF line endings read the same as LF.

If no file exists yet, load Claude Code's bundled `plugin-authoring` skill once in a session or point `MODSMITH_TYPES_FILE` at a local types snapshot.

## Community Catalog & Capability Tools

| Tool | Inputs | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `search_mods` | `query?`, `category?` (`mod`, `plugin`, `skill`, `mcp-server`, `hook`, `agent`, `command`, `config`, `harness`, `ide-plugin`; default `mod`), `sub?` (`automation`, `context-memory`, `dashboards`, `games`, `interface`, `security`, `while-you-wait`), `surface?` (`terminal` \| `desktop`), `page?` (`1`–`50`, 24/page) | Local & Remote | Searches `www.claudemod.com` live (never `/api/`, `/auth/`, or `/admin`) and returns name, slug, stars, badges, summary, and access footprint. |
| `get_mod` | `slug` (required) | Local & Remote | Returns full `claudemod.com` metadata (repo, author, license, stars, category, access footprint, scanned commit, install commands, tags) plus `$` methods and events from `capabilities.json` when present. |
| `browse_new` | `category?`, `limit?` (`1`–`50`, default `15`) | Local & Remote | Lists newest entries from `claudemod.com`'s RSS feed (~50 recent items), newest first. |
| `compare_mods` | `slugs` (`2`–`4` distinct slugs) | Local & Remote | Side-by-side comparison of stars, license, access footprint, category, language, and repository. |
| `find_similar` | `slug?` and/or `description?`, `limit?` (`1`–`20`, default `8`) | Local & Remote | Ranks similar listed mods by shared terms across names, summaries, and categories (caches full index for 1 hour). |
| `capability_matrix` | `noun?` (`"ui"`, `"$.ui"`, `"$.ui.toast"`), `event?` (`"tool.call"`), `mod?` (slug substring) | Local & Remote | Queries the shipped 42-mod capability matrix (`src/api/capabilities.json`) for which community mods use specific `$` nouns, methods, or events. |
| `find_capability` | `pattern` (`2`–`120` chars), `limit?` (`1`–`50`, default `20`) | Local only | Runs GitHub code search scoped to `path:hooks`, filters snippets for literal matches, and marks hits listed on `claudemod.com`. Requires a GitHub token. |

## Code Reuse & Attribution Tools

| Tool | Inputs | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `mod_source` | `mod` (`claudemod.com` slug, GitHub URL, or `owner/repo`), `file?` | Local & Remote | Resolves a repo (including monorepo subfolders) pinned to a commit SHA; lists files when `file` is omitted or reads up to 24,000 chars of a file. |
| `extract_technique` | `mod`, `file`, `start_line?`, `end_line?` | Local & Remote | Extracts a file or line range (up to 30,000 chars / 60 KB serialized) under a syntax-matched attribution comment header (commit URL, repo, latest file commit author, license, listing URL) with explicit `none` and `copyleft` (GPL/AGPL) license warnings. |

## Build & Validation Tools

| Tool | Inputs | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `scaffold_mod` | `directory` (absolute path, new or empty), `name` (lowercase hyphenated, max 64 chars, cannot be `claude` or start with `claude-`), `kind`, `description`, `author` | Local only | Generates a strict-validating starter mod (`.claude-plugin/plugin.json`, `README.md`, `hooks/hooks.json`, `hooks/register.ts(x)`, and starter `hooks/<name>.test.ts(x)`). |
| `validate_mod` | `directory` (absolute path holding `.claude-plugin/plugin.json`) | Local only | Runs `claude plugin validate --strict` (120 s timeout) and, if `*.test.ts(x)` files exist, `claude plugin test` (180 s timeout). Requires `claude` on `PATH`. |

### Starter Scaffold Templates (`src/server/dev/templates.ts`)

| `kind` | Generated Module | Starter Behavior |
| :--- | :--- | :--- |
| `command` | `hooks/register.ts` | Registers a slash command on `session.start` and replies with text on `command.run`. |
| `pane` | `hooks/register.tsx` | Registers a slash command that calls `$.ui.open` and renders a `Pane` component via `ui.render` across `terminal` and `desktop`. |
| `guard` | `hooks/register.ts` | Intercepts `tool.call` (`Read`) to deny private key paths and fails closed in `.catch(...)` if the check throws before `next` is called. |
| `status` | `hooks/register.ts` | Counts `tool.call` invocations and updates the status line via `$.ui.status`. |

## GitHub Authentication Tools

| Tool | Inputs | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `github_status` | *(none)* | Local only | Reports whether Modsmith has a GitHub token, its source (`env`, `gh`, or `saved`), and the authenticated `@login` without ever displaying the token. |
| `github_login` | `check?` (boolean) | Local only | Write-annotated sign-in helper: returns `gh auth login --web --hostname github.com` when `gh` is installed, or starts/polls GitHub OAuth device flow when `MODSMITH_GITHUB_CLIENT_ID` is configured. |

## Interactive MCP App Views (`ui://mods/<slug>/v1`)

All 9 view URIs are declared in `src/contract/mod-views.ts` (`VIEW_PREFIX = "mods"`, `VIEW_MAJOR = 1`), registered through `@helms-ai/mcp-kit/apps` (`src/server/views/register.ts`), and served from one single-file React bundle (`dist/apps/mods.html`):

| View URI | Tool | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `ui://mods/gallery/v1` | `search_mods` | Local & Remote | Interactive card gallery with open/compare actions |
| `ui://mods/new/v1` | `browse_new` | Local & Remote | Card gallery for newest `claudemod.com` RSS entries |
| `ui://mods/detail/v1` | `get_mod` | Local & Remote | Mod detail card with license, access footprint, install commands, and capability hooks |
| `ui://mods/compare/v1` | `compare_mods` | Local & Remote | Side-by-side comparison table for 2–4 mods |
| `ui://mods/matrix/v1` | `capability_matrix` | Local & Remote | Interactive `$` noun/method and event grid across community mods |
| `ui://mods/technique/v1` | `extract_technique` | Local & Remote | Source viewer with attribution header, license banner, and clipboard copy button (`clipboardWrite`) |
| `ui://mods/signin/v1` | `github_login` | Local only | Sign-in card showing `gh` command or device code with live status polling (`clipboardWrite`) |
| `ui://mods/api/v1` | `api_lookup` | Local only | Live API explorer showing declarations, doc comments, and `added`/removed drift markers |
| `ui://mods/drift/v1` | `api_drift` | Local only | Build drift report highlighting added and removed `$` names, events, and types |

## Related Documentation

- See how local and remote servers wire these tools in [Server & Worker Architecture](../architecture/server-and-worker.md).
- Read full GitHub auth, redaction, and network allowlist details in [GitHub Auth & Security](github-auth-and-security.md).
- Explore how Mod Studio calls these tools over `$.mcp` in [Mod Studio](../getting-started/mod-studio.md).
- Return to [Modsmith Overview](../getting-started/overview.md).

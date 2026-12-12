---
type: Overview
title: Modsmith Overview
description: Claude Code plugin for researching, scaffolding, and validating Claude Code mods with a source-tiered OKF knowledge base, live build drift checks, Mod Studio UI, and a remote claude.ai Worker.
status: stable
tags: [overview, modsmith, claude-code, mods, okf, source-tiers]
generated:
  by: process:code-to-docs-audit
  at: "2026-12-12T20:25:00Z"
stale_after: "2027-06-12T20:25:00Z"
---

# Modsmith Overview

**Modsmith** (`v0.2.1`) is a Claude Code plugin for building **Claude Code mods** — plugins whose hooks module (`hooks/hooks.json` pointing at a TypeScript/TSX register module) customizes Claude Code's own terminal and desktop interface or behavior. It is specifically built for Claude Code mods rather than generic MCP Apps.

Modsmith combines five layers:

1. **Curated OKF 0.2 Knowledge Base (`knowledge/`)** — 199 source-rated concepts across 11 folders (`anatomy`, `events`, `api`, `ui`, `look`, `state`, `community`, `testing`, `sharing`, `versions`, `sources`), mounted read-only in this portal's **Knowledge Base** bundle.
2. **Local stdio MCP Server (`modsmith`)** — 17 MCP tools and 9 interactive MCP App view URIs (`ui://mods/<view>/v1`) covering knowledge search, live installed Claude Code type inspection (`api_lookup`, `api_drift`), `claudemod.com` discovery, GitHub code search, license-aware code reuse, scaffolding, strict validation, and GitHub sign-in.
3. **Mod Studio (`hooks/register.tsx`)** — Modsmith ships as a Claude Code mod itself, adding the 5-tab `/mods` pane, 4 slash commands, a session status line, and automatic post-edit `validate_mod` checks.
4. **10 Topic Skills & 2 Agents (`skills/`, `agents/`)** — Guided workflows and read-only research/review subagents mounted read-only in this portal's **Skills & Agents** bundle.
5. **Remote Cloudflare Worker (`src/worker/`)** — Serves Modsmith's 10 read-only tools and 6 remote views over stateless Streamable HTTP at `/mcp` for `claude.ai` custom connectors.

## Source Authority Order & Rating Tiers

Every Modsmith skill and agent consults sources in strict priority order:

1. The `plugin-authoring` skill bundled with your installed Claude Code build (primary truth).
2. Modsmith's shipped OKF `knowledge/` bundle via `kb_search` and `kb_read`.
3. Live type inspection against your installed Claude Code build via `api_lookup` and `api_drift`.
4. Community mods and techniques (`search_mods`, `capability_matrix`, `mod_source`, `extract_technique`), treated strictly as leads to verify against your build.

Every knowledge concept and MCP answer carries a **source tier** (`T1`–`T5`), **stability** (`stable`, `undocumented`, or `fragile`), and the `verified_on` build (`src/api/manifest.json` currently tracks Claude Code build `2.1.337` with 24 `$` nouns, 185 events, and 537 exported types; `src/api/capabilities.json` indexes 42 community mods):

| Tier | Source | Guidance |
| :--- | :--- | :--- |
| **T1** | Engine types (`claude-code.d.ts`) and bundled `plugin-authoring` skill | Authoritative for the named build |
| **T2** | Official documentation and Claude Code changelog | Official reference |
| **T3** | Anthropic official example plugins | Verified official patterns |
| **T4** | Community mod source code | Lead only — verify with `api_lookup` |
| **T5** | Blogs, forums, and social posts | Lead only — verify with `api_lookup` |

Any fact rated `T4`, `T5`, `fragile`, or `undocumented` is flagged by `kb_search` and `kb_read` as a lead rather than a guaranteed API.

## Installation

### Claude Code Marketplace

```bash
claude plugin marketplace add ryanhelms/marketplace
claude plugin install modsmith@ryanhelms
```

### Local Development Checkout

Dependencies under `@helms-ai/` are hosted on GitHub Packages and require a token with `read:packages`:

```bash
NODE_AUTH_TOKEN=$(gh auth token) npm ci
npm run build
claude --plugin-dir .
```

### Remote Connector (`claude.ai`)

Deploy or run the read-only Cloudflare Worker (`src/worker/`) and add its `/mcp` URL as a custom connector in `claude.ai`. See [Server & Worker Architecture](../architecture/server-and-worker.md) for deployment and rate limits.

## Continue Reading

- Use the live `/mods` pane, slash commands, and post-edit validation in [Mod Studio](mod-studio.md).
- Inspect the local stdio server and remote Cloudflare Worker split in [Server & Worker Architecture](../architecture/server-and-worker.md).
- Explore all 10 topic skills, 2 agents, and the shipped KB layout in [Skills, Agents & Knowledge Base](../architecture/skills-and-agents.md).
- Browse all 17 MCP tools and 9 view URIs in [MCP Tools & Views](../reference/mcp-tools-and-views.md).
- Review GitHub authentication, network allowlists, and safety boundaries in [GitHub Auth & Security](../reference/github-auth-and-security.md).
- Run tests, evals, and data refreshes with [Testing, Evals & Maintenance](../development/testing-and-evals.md).

---
type: Architecture
title: Skills, Agents & Knowledge Base
description: Map of Modsmith's 10 topic skills, 2 read-only subagents, 203-concept OKF knowledge bundle, API manifest, and 42-mod capability matrix.
status: stable
tags: [architecture, skills, agents, knowledge-base, okf, capabilities]
generated:
  by: process:code-to-docs-audit
  at: "2026-12-15T14:00:00Z"
stale_after: "2027-06-15T14:00:00Z"
---

# Skills, Agents & Knowledge Base

Modsmith ships 10 topic skills under `skills/`, 2 read-only specialized agents under `agents/`, and a 203-concept OKF 0.2 knowledge bundle under `knowledge/`. All three are protected runtime plugin assets listed in `vendor.json` and surfaced read-only in this portal under the **Knowledge Base** and **Skills & Agents** mounts.

## Topic Skills (`skills/`)

Every topic skill enforces the same source authority order (bundled `plugin-authoring` skill -> `kb_search`/`kb_read` -> live `api_lookup`/`api_drift` -> community leads), labels claims with tier and stability, and declines permission-prompt or safety-hook bypass requests.

| Skill | Responsibility |
| :--- | :--- |
| `mod-dev` | Entry point: plan a mod, choose a starter template, scaffold/validate it, and route to the right topic skill |
| `mod-ui` | Render UI through `ui.render` and `$.ui`: `Pane`, `AbovePrompt`, `ToolUse`, `ContextMenu`, `Box`/`Text`, status lines, and toasts |
| `mod-themes` | Author theme mods via `$.theme`: colors, grounds, backdrops, sound, and message style |
| `mod-events-hooks` | Hook events with `on(event, matcher?, handler)` and `next`, including `tool.call`, `tool.check`, `prompt.submit`, `turn.complete`, and `session.start` |
| `mod-tools-agents-model` | Use host and session `$` nouns: `$.tool`, `$.command`, `$.agent`, `$.model`, `$.mcp`, `$.process`, `$.http`, `$.prompt`, `$.turn`, `$.session`, `$.fs`, `$.clock`, `$.settings`, `$.env`, `$.config`/`userConfig`, `$.audio`, `$.vcs`, `$.wasm`, and `$.telemetry` |
| `mod-state` | Persist and share values using atoms, `$.state`, transcript state, `$.store`, and state type contracts |
| `mod-testing-sharing` | Run `claude plugin validate --strict` and `claude plugin test`, debug failures, version, and publish mods |
| `mod-hacks` | Explain `T4` community techniques (cache keepalive, compaction steering, token accounting, companion services) strictly as leads to verify |
| `mod-research` | Search, compare, and rank mods on `claudemod.com` and refresh local modsmith capability data |
| `mod-reuse` | Inspect mod files via `mod_source` and copy snippets with license verification and attribution headers via `extract_technique` |

## Specialized Agents (`agents/`)

Both agents are strictly read-only (`model: inherit`) and load deferred Modsmith MCP tools through `ToolSearch`:

| Agent | Purpose | Output Contract |
| :--- | :--- | :--- |
| `mod-researcher` | Finds prior art and compares candidates across `search_mods`, `find_similar`, `capability_matrix`, `get_mod`, `compare_mods`, and `mod_source`. Never installs mods, copies code, or reads excluded bypass mods. | Ranked shortlist ordered by **fit -> health (`api_lookup`) -> reuse license -> stars**, with sources, gaps, and unchecked items. |
| `mod-reviewer` | Audits a user's mod folder using `validate_mod`, `api_drift`, `plugin-authoring`, `api_lookup`, and OKF concepts (`anatomy/`, `events/`, `ui/`, `state/`, `testing/`). Checks safety and license attribution first. | Verdict, installed build/drift summary, validator output, and findings grouped by **Critical, High, Medium, Low** with `file:line` references. |

## Shipped OKF Knowledge Base (`knowledge/`)

The `knowledge/` directory is a conformant OKF 0.2 bundle (validated in `npm test` via `node scripts/okf-check.mjs`) holding **203 concepts** across 11 domain folders:

| Folder | Concepts | Focus |
| :--- | ---: | :--- |
| `anatomy/` | 15 | Mod file layout, `$` interface, `on`/`next`, matchers, `.catch`, hot reload, `userConfig`, `no-jit` |
| `events/` | 17 | Event lifecycle (`session.start`, `prompt.*`, `tool.*`, `turn.*`, `ui.render`, streaming) |
| `api/` | 22 | Reference concepts for every `$` noun (`ui`, `theme`, `tool`, `agent`, `model`, `mcp`, `fs`, `process`, `http`, `audio`, `clock`, `state`, `store`, etc.) |
| `ui/` | 18 | `ui.render` components (`Pane`, `AbovePrompt`, `ToolUse`, `ContextMenu`), layout, elements by surface, inputs, media, status, toasts |
| `look/` | 7 | Themes, `makeColors`, grounds/glass, backdrops/scenes, sound, per-project themes |
| `state/` | 6 | Atoms, `$.state`, transcript state, `$.store`, reload behavior, type contracts |
| `community/` | 40 | `T4` community integration, session, and UI techniques plus `community/integration/excluded-techniques` |
| `testing/` | 6 | `validate`, `plugin-test`, `plugin-eval`, type-checking, seeding stored values, debug failure lines |
| `sharing/` | 3 | GitHub marketplaces, organization libraries, versioning |
| `versions/` | 11 | Per-release Claude Code mod API changes (`2.1.287` through `2.1.340`) and breaking changes |
| `sources/` | 54 | Provenance records for Claude Code `2.1.337` types/docs, official examples, and crawled community repos |

## Shipped API Manifest & Capability Matrix (`src/api/`)

Modsmith ships no copy of Anthropic's `claude-code.d.ts` prose or third-party mod code. Instead, `src/api/` stores compact name-only metadata:

- **`src/api/manifest.json`** — Extracted by `scripts/api-manifest.ts` from Claude Code build `2.1.337`: **24 `$` nouns**, **185 events**, and **537 exported types**. Used by `api_drift` and `api_lookup` to flag newly added or removed names in your installed build.
- **`src/api/capabilities.json`** — Generated by `scripts/capability-matrix.ts` from a local crawl (`scripts/crawl.ts`) and filtered against `manifest.json`: indexes **42 community mods** with slug, repo, commit SHA, license, `$` methods, and events used.

## Related Documentation

- Review the source authority hierarchy in [Modsmith Overview](../getting-started/overview.md).
- Inspect the tools backing these skills and agents in [MCP Tools & Views](../reference/mcp-tools-and-views.md).
- Read the safety policy enforced across all skills and agents in [GitHub Auth & Security](../reference/github-auth-and-security.md).
- See how to refresh `manifest.json` and `capabilities.json` in [Testing, Evals & Maintenance](../development/testing-and-evals.md).

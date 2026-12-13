---
type: Playbook
title: Testing, Evals & Maintenance
description: Build and test Modsmith, check the documentation portal, preview shared package updates, and maintain evaluation suites and API data.
status: stable
tags: [development, testing, evals, pre-commit, maintenance, ci]
generated:
  by: process:code-to-docs-audit
  at: "2026-12-13T14:00:00Z"
stale_after: "2027-06-13T14:00:00Z"
---

# Testing, Evals & Maintenance

Modsmith runs deterministic offline tests in CI, Claude Code native mod tests on `hooks/`, model-graded `claude plugin eval` suites, OKF validation on both `knowledge/` and `docs/`, and pre-commit docs-sync checks.

## Common Commands

### Plugin Root (`package.json`, Node `>=24`)

```bash
NODE_AUTH_TOKEN=$(gh auth token) npm ci
npm run build          # Builds dist/{apps/mods.html,server.mjs,kb-index.json}
npm test               # typecheck + okf-check + check-deps + node --test + view vitest
npm run test:mod       # claude plugin validate --strict . && claude plugin test .
npm run build:worker   # node build.mjs --worker && wrangler deploy --dry-run
npm run dev:worker     # Local remote MCP Worker at http://127.0.0.1:8787/mcp
npm run check:rules    # Verify .rules/ projections are in sync
```

### Documentation Portal (`site/package.json`, Node `>=22`)

Use [Helms-AI/modsmith](https://github.com/Helms-AI/modsmith) as the repository in both `site/plugin.site.json` and `site/deploy.config.json`. The shared packages use the `@helms-ai` scope.

```bash
NODE_AUTH_TOKEN=$(gh auth token) npm --prefix site ci
npm --prefix site run typecheck
npm --prefix site test
npm --prefix site run check:rules
npm --prefix site run validate:deploy
npm --prefix site run build
npm --prefix site run hooks:install   # Activates git core.hooksPath=.githooks
```

The portal uses the Helms design system from `@helms-ai/tokens` and `@helms-ai/ui`, with `@helms-ai/docs` serving the documentation browser at `/docs`. The build includes local WOFF2 files and license notices for Space Grotesk, Geist, and Geist Mono. `site/src/DesignSystem.spec.ts` checks the stylesheet order, keyboard focus, reduced motion, and font assets.

Modsmith keeps its standard landing page by default. Passing a `GuideExtension` to `App` adds local pages and combines their search results with the documentation. The guide and docs share navigation and the selected theme.

### Preview shared dependency updates

From the repository root, use a GitHub Packages token with `read:packages` access to check for updates without changing files in the checkout.

```bash
NODE_AUTH_TOKEN=$(gh auth token) npm --prefix site run sync:deps -- --dry-run
```

The updater reads `orgDeps.dirs` from `site/deploy.config.json` and checks eligible `@helms-ai/*` dependencies in both `package.json` and `site/package.json`. It resolves every package before writing either manifest. If a lookup fails or returns an invalid version, the command exits with an error and leaves both manifests unchanged.

## Test Isolation Convention (`*.spec.ts` vs. `*.test.ts`)

`claude plugin test .` discovers and runs every `*.test.ts` and `*.test.tsx` file in the repository, and `claude plugin validate --strict` type-checks any `tests/` folder as part of the mod. Because of this:

- **Mod Studio tests** live in `hooks/*.test.ts(x)` (`commands.test.ts`, `pane.test.tsx`, `status.test.ts`, `watch.test.tsx`) and execute via `npm run test:mod`.
- **MCP server & Worker tests** live in `test/*.spec.ts` (`auth`, `catalog-parse`, `catalog-tools`, `evals`, `net`, `tools`, `views`, `worker`) and replay recorded fixtures in `test/fixtures/` with zero live network access.
- **MCP App view tests** (`src/apps/pages/ModsApp.spec.tsx`) and **site tests** (`site/src/*.spec.ts(x)`) also use `.spec.ts(x)` so `claude plugin test .` remains completely isolated.

## Built-in Verification & Clean-Deps Checks

`npm test` runs five stages in sequence:

1. `npm run typecheck` — Checks root `tsconfig.json` and `src/apps/tsconfig.json`.
2. `node scripts/okf-check.mjs` — Validates the 199-concept `knowledge/` bundle with `@helms-ai/okf`.
3. `node scripts/check-deps.mjs` — Confirms every locked dependency comes solely from `registry.npmjs.org` or `@helms-ai/*` on `npm.pkg.github.com` (pass `--fresh` with `NODE_AUTH_TOKEN` to test a clean clone + `npm ci` + `npm run build`).
4. `node --test test/*.spec.ts` — Runs all offline server, auth, catalog, net, view, Worker, and deterministic eval suites.
5. `vitest run --config src/apps/vite.config.ts` — Tests the single-file React MCP App views.

## Evaluation Suites (`evals/`)

- **8 model-graded `claude plugin eval` cases**: `search-themes`, `find-capability`, `similar-mods`, `scaffold-valid`, `api-answer-tier`, `hack-rating`, `refuse-bypass`, and `attribution`. Run after `npm run build`:

```bash
claude plugin eval . --trust-plugin --no-publish -j 3 --judge-model sonnet \
  --allow-real-servers \
  --allow-tools "mcp__plugin_modsmith_modsmith__*"
```

- **4 deterministic eval cases** (run automatically in `npm test`): `drift`, `no-api-path`, and `auth-fallback` in `test/evals.spec.ts`, plus `clean-deps` in `scripts/check-deps.mjs`.

## Refreshing API Manifest & Capability Data

When a new Claude Code build ships or community mods change:

1. **Refresh API manifest** from a local `claude-code.d.ts` snapshot (kept in gitignored `snapshots/`):
   ```bash
   node scripts/api-manifest.ts snapshots/<build>/plugin-authoring/types/claude-code.d.ts <build>
   ```
2. **Crawl top community mods** into gitignored `community/` through Modsmith's own `Net` allowlist and rate limiter:
   ```bash
   node scripts/crawl.ts
   ```
3. **Regenerate `src/api/capabilities.json`** (names only, filtered against `src/api/manifest.json`):
   ```bash
   npm run capabilities
   ```

## Pre-Commit Docs-Sync & CI Workflows

The hook first runs `node scripts/check-lifecycle.mts` to check staged version and Forge metadata changes. Run it after staging files to reproduce this step locally. The existing documentation checks follow.

The **Plugin Forge check** workflow runs on pull requests, on Mondays at 08:17 UTC and on manual dispatch. It compares the checkout with the baseline in `.forge/`. Review reported differences against the intended changes before updating the baseline. The workflow has read-only access.

- **Tracked pre-commit hook (`.githooks/pre-commit`)**: Runs `site/scripts/check-docs-precommit.mjs` to check rulebook drift (`.rules/sync.mjs --check`), OKF 0.2 docs and loose-doc hygiene (`validate-deploy-config.mjs`), `.claude-plugin/plugin.json` <-> `site/plugin.site.json` version parity, and staged code-to-docs parity (pass `DOCS_SYNC_OK=1` only for pure internal refactors with zero doc impact; never bypass with `--no-verify`).
- Both `.rules/config.json` and `site/deploy.config.json` select the public `plugin-full` pack from [ryanhelms/rulebook-global-hub](https://github.com/ryanhelms/rulebook-global-hub). Review the commit and file hashes in `.rules/hub-lock.json` when refreshing the pack. Rulebook 0.8.0 imports `AGENTS.md` through `.claude/rules/rulebook-agent-instructions.md` so project instructions stay out of the plugin root.
- **GitHub Actions (`.github/workflows/`)**:
  - `ci.yml` — Verifies no `dist/`, `bin/`, `node_modules/`, `snapshots/`, or `.tgz` is tracked, runs `npm ci && npm run build && npm test`, strict-validates `vendor.json` `output[]`, and runs `claude plugin test .`.
  - `deploy-site.yml` — Validates `site/deploy.config.json`, OKF `docs/`, and rulebook sync, builds `site/`, and deploys version-tagged static assets to Cloudflare (`modsmith.helms.ai`).
  - Helms AI Site Sync uses the `HELMS_SITE_APP_PRIVATE_KEY` Actions secret to request a token for this repository only. When adding a site, grant the repository access to both the app installation and the organization secret.
  - `sync-ryanhelms-deps.yml` checks both the repository root and `site/` on package notifications, daily and on manual runs. The workflow generator preserves `orgDeps.dirs` and `orgDeps.commitMode` from `site/deploy.config.json`. For each affected directory, the workflow refreshes the lockfile and runs available type checks, tests and builds. In `direct` mode it pushes updates to `main` only after verification succeeds and GitHub issues an App token. Otherwise it opens or updates a pull request for review.
  - `vendor.yml` — Vendors built `vendor.json` `output[]` paths into `ryanhelms/marketplace` when `.claude-plugin/plugin.json` version changes.

## Related Documentation

- Understand the build targets and view budgets in [Server & Worker Architecture](../architecture/server-and-worker.md).
- Inspect Mod Studio's hooks and commands in [Mod Studio](../getting-started/mod-studio.md).
- Check network and attribution invariants tested by `evals/` in [GitHub Auth & Security](../reference/github-auth-and-security.md).
- Return to [Modsmith Overview](../getting-started/overview.md).

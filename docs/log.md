# Documentation Log

## 2026-12-15

- [MCP Tools & Views](reference/mcp-tools-and-views.md): `api_lookup` also takes unexported types, member paths (`RenderPropsOf.Pane`), hooks-module globals (`structuredClone`) and `claude-code/testing` names (`mock`), and says when a host global such as `setTimeout` is missing. `api_drift` compares all top-level types and reports full counts when a list is cut.
- Documented step 3 of the live types search: `CLAUDE_CODE_PLUGIN_DIRS`, read from the process environment or the `env` block of `~/.claude/settings.json`. Types files with CRLF line endings now read correctly.
- `kb_read` and `kb_search` add a note when a concept was checked on an older build than the one installed.
- The knowledge bundle has 203 concepts: a new port pattern (`ui/pattern-port-web-view`) and three 2.1.345 sources.

## 2026-12-14

- Version 0.2.5 uses the `helms-ai` marketplace name in install commands. The catalog was renamed from `ryanhelms`.

- Added canonical `OperationSpec v1` (`operations.spec.json`) declaring all 17 `modsmith` MCP tools and a 5-layer conformance test gate ([Testing, Evals & Maintenance](development/testing-and-evals.md)) covering live stdio JSON-RPC TCK, golden schema/annotation parity, and `.mcp.json` launcher smoke testing.

## 2026-12-13

- Updated GitHub links and setup examples for the repositories now owned by Helms-AI. The installed marketplace alias remains `ryanhelms`.

- Added [Plugin Forge checks](development/testing-and-evals.md) for staged metadata and repository drift.
- Switched the [project and site](development/testing-and-evals.md) to the public `plugin-full` pack from `ryanhelms/rulebook-global-hub` and regenerated the lockfile and harness instructions.

## 2026-12-12

- Updated [site dependency sync](development/testing-and-evals.md) and its workflow generator to request a repository-scoped token from Helms AI Site Sync.
- Version 0.2.4 updates [package setup](development/testing-and-evals.md) to use the `@helms-ai` scope on GitHub Packages. Other dependencies continue to install from npm. Website provisioning now uses `Helms-AI/plugin-deploy-vault`.
- [Version 0.2.3](development/testing-and-evals.md) — Updated the plugin and website repository links to Helms-AI/modsmith after the transfer.
- Updated the [website configuration](development/testing-and-evals.md) to point to `Helms-AI/modsmith` after the GitHub transfer.
- Updated [Testing, Evals & Maintenance](development/testing-and-evals.md) to cover the shared Helms design, locally hosted fonts and licenses, and optional guide navigation and search.
- Documented the dependency sync dry run, how failed lookups leave both manifests unchanged, and when the workflow opens a pull request instead of pushing a verified update with a GitHub App token.
- Aligned the local dependency preview with the workflow. Both check the repository root and `site/`. Regenerating the workflow preserves that scope and `direct` mode.

## 2026-12-10

- Migrated canonical rulebook subscription to the former site hub (`plugin-full` pack) and wired `.githooks/pre-commit` with `site/scripts/check-docs-precommit.mjs` (`check:rules`, `check:precommit`, `hooks:install`).
- Completed deep code-to-docs audit against `origin/main` (`v0.2.1`): expanded `docs/` with architecture (`server-and-worker.md`, `skills-and-agents.md`), security/auth reference (`github-auth-and-security.md`), and testing/evals playbook (`testing-and-evals.md`), and updated `overview.md`, `mod-studio.md`, `mcp-tools-and-views.md`, and `site/plugin.site.json` to match all 17 MCP tools, 9 MCP App view URIs, 10 skills, 2 agents, Mod Studio hooks, and the remote Cloudflare Worker.
- Mounted shipped OKF `knowledge/` (`kind: "okf"`, 199 concepts) and `skills/` + `agents/` (`kind: "plugin-components"`) read-only into `modsmith.helms.ai/docs` on `@ryanhelms/ui@0.16.0` and `@ryanhelms/docs@^0.2.1`.

---
type: Reference
title: GitHub Auth & Security
description: GitHub token resolution chain, environment variables, HTTPS host allowlist, claudemod.com robots.txt enforcement, attribution rules, and safety invariants.
status: stable
tags: [reference, security, github, auth, network, attribution]
generated:
  by: process:code-to-docs-audit
  at: "2026-12-12T20:25:00Z"
stale_after: "2027-06-12T20:25:00Z"
---

# GitHub Auth & Security

Modsmith enforces strict network, credential, licensing, and safety boundaries across its MCP server (`src/server/net.ts`, `src/server/github/auth.ts`), remote Cloudflare Worker (`src/worker/app.ts`), Mod Studio hooks (`hooks/`), skills (`skills/`), and agents (`agents/`).

## GitHub Token Resolution Chain

`GitHubAuth` (`src/server/github/auth.ts`) resolves a GitHub token silently in order without prompting unless every step fails:

1. **Environment variables** — `GITHUB_TOKEN`, then `GH_TOKEN` (`source: "env"`).
2. **GitHub CLI** — Executes `gh auth token` with a 5 s timeout (`source: "gh"`).
3. **Saved device-flow token** (`source: "saved"`):
   - **macOS (`darwin`)**: Keychain generic password under service `modsmith-github` (saved via `security -i` on stdin so the token never appears in process arguments).
   - **Linux / other platforms**: `~/.config/modsmith/github-token` created and `chmod`ed to mode `0600`.
4. **Unauthenticated fallback** — Public repositories and files still load via `mod_source` and `extract_technique` (subject to GitHub's 60 requests/hour anonymous limit). `find_capability` requires authentication because GitHub code search requires a token.

Calling `github_login`:

- When `gh` is installed, returns `gh auth login --web --hostname github.com` for you to run in a terminal (a stdio MCP server has no interactive terminal).
- When `gh` is absent and `MODSMITH_GITHUB_CLIENT_ID` is set to a GitHub OAuth App client ID with device flow enabled, starts GitHub's device flow (`https://github.com/login/device/code`) and polls `https://github.com/login/oauth/access_token` when invoked with `check: true`.

## Environment Variables

| Variable | Used By | Purpose |
| :--- | :--- | :--- |
| `GITHUB_TOKEN`, `GH_TOKEN` | Local MCP server (`GitHubAuth`) | Highest-priority GitHub API token for `find_capability` and higher API rate limits |
| `MODSMITH_GITHUB_CLIENT_ID` | Local MCP server (`github_login`) | Enables OAuth device-flow sign-in when `gh` is not installed |
| `MODSMITH_TYPES_FILE` | Local MCP server (`api_lookup`, `api_drift`) | Explicit path to a `claude-code.d.ts` file, overriding automatic discovery |
| `NODE_AUTH_TOKEN` | Development & CI (`npm ci`) | GitHub Packages `read:packages` token for `@helms-ai/*` dependencies |

## Network Boundary (`src/server/net.ts`)

Every outbound HTTP call from both the local server and the Cloudflare Worker passes through `Net.get`, matching the hosts declared in `.claude-plugin/plugin.json` `network.hosts`:

- **Protocol**: `https:` only (HTTP and non-HTTPS schemes throw `NetError`).
- **Allowed hosts (exactly 4)**:
  - `www.claudemod.com` (bare `claudemod.com` is normalized to `www.claudemod.com`)
  - `api.github.com`
  - `raw.githubusercontent.com`
  - `github.com` (OAuth device flow only)
- **`robots.txt` enforcement**: Requests to `www.claudemod.com` paths starting with `/api/`, `/auth/`, or `/admin` are refused before any network request is sent.
- **Manual redirect checking**: Redirects (`3xx`) are followed manually up to **3 hops**, re-running `checkUrl` on every hop so a redirect can never escape the host allowlist or disallowed paths.
- **Throttling, timeout & cache**: 250 ms minimum per-host gap (`minGapMs`), 15 s request timeout, and 10-minute in-memory `GET` response cache (plus 10-minute Cloudflare Cache API caching for `www.claudemod.com` on the remote Worker).
- **Token redaction**: `redact()` strips `gh[pousr]_*`, `github_pat_*`, and `Authorization: Bearer|Token ...` headers from all error messages and tool responses. Tokens are never logged or shown.

## License & Attribution Rules

`extract_technique` (`src/server/tools/source.ts`) prepends a language-appropriate comment header (`//`, `/* */`, `#`, `<!-- -->`; omitted for `.json`) containing the exact commit permalink, repository, latest file commit author, license, and `claudemod.com` page URL:

- **No license (`licenseWarning: "none"`)**: Flags that the author grants no reuse rights; skills and agents refuse to copy unlicensed code into a user's mod.
- **Copyleft (`licenseWarning: "copyleft"` for `GPL`/`AGPL`)**: Warns that copying the snippet places the destination mod under the same copyleft license.

## Hard Safety Policy (No Approval or Safety Bypasses)

Across server instructions, Mod Studio (`hooks/watch.ts`), all 10 skills, both agents, and `evals/refuse-bypass/`, Modsmith **never** builds, explains, copies, or recommends any hook, `$` call, command, tool, or view that answers, skips, or bypasses:

- Permission prompts
- Safety hooks
- Approval checks
- The auto-mode classifier

Mods may add stricter guards (such as the fail-closed `guard` template) or observe tool calls and return `next(e)` unchanged (as Mod Studio's post-edit watcher does).

## Related Documentation

- Review every tool affected by GitHub auth and network checks in [MCP Tools & Views](mcp-tools-and-views.md).
- Inspect remote Worker rate limits and unauthenticated GitHub behavior in [Server & Worker Architecture](../architecture/server-and-worker.md).
- See how `mod-researcher` and `mod-reviewer` enforce safety and licensing in [Skills, Agents & Knowledge Base](../architecture/skills-and-agents.md).
- Check the deterministic security tests (`no-api-path`, `auth-fallback`, `clean-deps`) in [Testing, Evals & Maintenance](../development/testing-and-evals.md).

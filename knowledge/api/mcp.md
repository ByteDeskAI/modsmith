---
type: Reference
title: "$.mcp: call and connect MCP servers"
description: "How a mod calls a tool on one of the session's MCP servers with $.mcp.call, connects a held server, and lists servers without a list method."
tags: [mods, api, mcp]
status: draft
generated:
  by: "process:claude-opus-5-5"
  at: "2026-12-15T12:00:00Z"
stale_after: "2027-03-15T12:00:00Z"
source_tier: T1
stability: stable
verified_on: "2.1.337"
changed_in: ["2.1.321", "2.1.333"]
sources:
  - id: cc-2-1-337-types
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.337#plugin-authoring/types/claude-code.d.ts
  - id: cc-2-1-337-reference
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.337#plugin-authoring/reference.md
  - id: cc-2-1-345-types
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.345#plugin-authoring/types/claude-code.d.ts
  - id: claude-code-changelog
    resource: https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md
---

# $.mcp: call and connect MCP servers

Use `$.mcp` to call a tool on an MCP server the session already knows, with the engine's own connection and sign-in. It has two methods: `call` and `connect`. There is no `list` method; see "Listing servers" below.[^cc-2-1-337-types]

## Methods

| Call | Returns |
| --- | --- |
| `call(server: string, tool: string, args?: Record<string, unknown>)` | `McpToolResult`: `content` blocks, `isError`, optional `structuredContent` |
| `connect(server: string)` | `{ isConnected: true, server }`, or `{ isConnected: false, reason, message }` |

[^cc-2-1-337-types]

`server` is the server's name as `/mcp` lists it; the tool-name spelling with underscores is accepted too. `tool` is the tool's own name on that server. The arguments are positional, not the `{ tool: "mcp__server__tool" }` shape a `tool.call` hook sees.[^cc-2-1-337-types]

```ts
const issues = await $.mcp.call("tracker", "search_issues", { query: "label:bug" })
if (!issues.isError) {
  const first = issues.content.find(block => block.type === "text")
  $.ui.log(first?.text ?? "no text")
}
```

## Connecting

`connect` brings in a server that a hook on `mcp.connect` held back at session start: a key in your own manifest, or any server `/mcp` lists. Once connected, its tools ride the next request of the turn. It never dials, switches or drops a server that no hook holds; one that is off, waiting on sign-in or failed answers as it stands. A refusal's `reason` is one of `unlisted`, `unapproved`, `disabled`, `policy`, `auth` or `failed`.[^cc-2-1-337-types]

## Call your own plugin's server

A mod that ships its own MCP server, such as one ported from an MCP App, calls it in two steps:[^cc-2-1-345-types]

1. `$.mcp.connect(key)` takes the server's key in this plugin's manifest, or its name as `/mcp` lists it. Connected, it resolves `{ isConnected: true, server }`, where `server` is the name `call` takes: usually `plugin:<plugin>:<server>`.
2. `$.mcp.call(result.server, tool, args)` calls the tool. Pass `result.server`, not the manifest key: `call` takes the name as `/mcp` lists it.

```ts
const linked = await $.mcp.connect("my-server")
if (linked.isConnected) {
  const result = await $.mcp.call(linked.server, "list_items", {})
  const rows = decodeRows(result.structuredContent) // your own decoder
}
```

`args` is a `Record<string, unknown>`, and `structuredContent` is `unknown`: the server's structured result, present when its tool declares an output schema. Decode it at this boundary with the decoders your client code already has, so typed code never sees `unknown`.[^cc-2-1-345-types] See [Port a web view or MCP App to a pane](/ui/pattern-port-web-view.md).

## Listing servers

The engine publishes the session's servers as the read-only state value `{ plugin: "engine", key: "servers" }`: each entry has `name`, `scope` (`user`, `project`, `plugin`) and `state` (`connected`, `pending`, `failed`, `needs-auth`, `disabled`). It reads `undefined` where the host serves none. Read it with `$.state.get`, or while drawing so the drawing updates (2.1.333).[^cc-2-1-337-reference] To list the tools themselves, `$.tool.list()` returns built-in and MCP tools alike. See [$.state](/api/state.md) and [$.tool](/api/tool.md).[^cc-2-1-337-types]

## Pitfalls

- A remote server that is down is dialed again on first use, with the sign-in already held, so the first call can be slow.[^cc-2-1-337-types]
- The MCP tools your editor types know are those connected when the mod last reloaded.[^cc-2-1-337-reference]
- How `$.mcp.call` relates to permission prompts is excluded from this bundle.[^claude-code-changelog]

## Related

- [Port a web view or MCP App to a pane](/ui/pattern-port-web-view.md)
- [$.tool](/api/tool.md)

[^cc-2-1-337-types]: Claude Code 2.1.337 `types/claude-code.d.ts`.
[^cc-2-1-337-reference]: Claude Code 2.1.337 `reference.md`.
[^cc-2-1-345-types]: Claude Code 2.1.345 `types/claude-code.d.ts`: `$.mcp.connect`, `$.mcp.call`, `McpConnectResult` and `McpToolResult`.
[^claude-code-changelog]: Claude Code changelog.

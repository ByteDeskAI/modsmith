---
type: Pattern
title: "Port a web view or MCP App to a pane"
description: "How to move a DOM-free web view (store, reducer, controller over ports, selectors to view models) into a mod's Pane: import the core, keep the store in an atom, and back each port with a $ call."
tags: [mods, ui, pane, port, mcp-app, adapter, atoms, pattern]
status: draft
generated:
  by: "process:claude-opus-5-5"
  at: "2026-12-15T14:00:00Z"
stale_after: "2027-03-15T14:00:00Z"
source_tier: T1
stability: stable
verified_on: "2.1.345"
sources:
  - id: cc-2-1-345-reference
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.345#plugin-authoring/reference.md
  - id: cc-2-1-345-types
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.345#plugin-authoring/types/claude-code.d.ts
  - id: cc-2-1-345-examples
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.345#plugin-authoring/examples
---

# Port a web view or MCP App to a pane

Use this when you already have a web view, such as an MCP App, whose logic does not touch the DOM: a store, a reducer, a controller that reaches the outside world through ports, and selectors that turn state into view models. Keep that core as it is. Replace only the shell around it:

- the store's memory becomes an atom;
- each port gets an adapter backed by a `$` call;
- the DOM view becomes a `ui.render` hook on `Pane` that draws the view models.

## 1. Import the core as it is

A hooks module, and every file it imports from the plugin, is an ES module named `.ts`, `.tsx`, `.jsx`, `.js`, `.mjs`, `.cjs`, `.mts` or `.cts`. A file named otherwise is not loaded. Import the plugin's files with an `import` declaration: a module holding `import()` does not load.[^cc-2-1-345-reference] So the core's files are imported directly, as long as they use static imports and only the module's globals.

The module has no DOM, no Node and no timers. Check the core against the list in [The $ interface and the module's sandbox](/anatomy/dollar-interface.md).[^cc-2-1-345-types]

## 2. The store becomes an atom

Do not keep the store in a module variable: a hot reload loses those. Keep it in `$.state` through an atom.[^cc-2-1-345-reference]

- `atom(ref, initial)`, `read($, source)` and `update($, atom, fn)` come from `import { … } from "claude-code"`.
- A render hook reads with `read`. That read subscribes the drawing, so a later write redraws exactly the readers, and nobody calls `$.ui.invalidate` for it.
- A render hook never writes. Write from a handler, such as `onPress`, or from another event's hook.
- `update` reads, applies `fn` and writes only if the version has not moved, and tries again on a miss. Pass the reducer as `fn`: `update($, store, s => reduce(s, action))`. Two actions before the redraw both land.[^cc-2-1-345-reference]

A `$.state` value outlives a reload, so new code meets what old code stored. Declare the key `Shaped<T>` and pass `{ shape: 'store-2' }` to `atom`: a value stored under any other tag, or none, then reads as `initial`. Change the tag when the store's fields change.[^cc-2-1-345-reference][^cc-2-1-345-types]

```tsx
import { atom, read, update } from "claude-code"
import type { EngineInterface, Register } from "claude-code"
import { initialState, reduce, selectView, type Action } from "./core/store"

const store = atom({ plugin: "my-mod", key: "store" } as const, initialState, { shape: "store-1" })
const dispatch = ($: EngineInterface, action: Action) => update($, store, s => reduce(s, action))

export const register: Register = on => {
  on("ui.render", { component: "Pane", requestId: "main" }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const view = selectView(await read($, store))
    return (
      <Box flexDirection="column">
        <Text bold>{view.title}</Text>
        {view.rows.map(row => (
          <Button key={row.id} onPress={() => dispatch($, { type: "select", id: row.id })}>{row.label}</Button>
        ))}
      </Box>
    )
  })
}
```

Call `on` inside `register`, or in a `session.start` hook while it runs. A later call throws.[^cc-2-1-345-types]

The bundled `pane.tsx` example has the same shape: an atom with a `shape` tag, a `tool.call` hook that writes with `update`, and a `Pane` hook that draws with `read`.[^cc-2-1-345-examples] See [Atoms and redraws](/state/atoms.md) for the state contract the atom needs.

## 3. One adapter per port

This is the Adapter pattern: the core keeps its port interfaces, and the mod supplies an implementation of each from `$`.

| Web view port | Mod adapter | Notes |
| --- | --- | --- |
| Tool client | `$.mcp.connect(key)`, then `$.mcp.call(result.server, tool, args)` | `call` takes the name `connect` returns, not the manifest key. See [$.mcp](/api/mcp.md). |
| Clipboard | `$.ui.copy({ text, surface: e.surface })` | Resolves `{ isCopied }`. See [$.ui status, toast, log, notify and copy](/api/ui-notices.md). |
| Focus manager | `autoFocus` on an element, `$.ui.focus({ requestId, key })` | The element is found by its `key`. |
| Scheduler | `$.clock.after`, `every`, `sleep` and `now` | There are no timers in the module. See [$.clock](/api/clock.md). |
| Container size | `e.props.bodyColumns`, `e.props.scroll.bodyRows`, `e.props.placement` | `bodyRows` is the room's rows, not the rows showing. See [Pane layout and scrolling](/ui/pane-layout.md). |
| Keyboard | Buttons and the focus ring | `ui.key` is terminal only and never in a full pane. See [Key chords with ui.key](/ui/ui-key.md). |

[^cc-2-1-345-types]

`$.mcp.call` answers an `McpToolResult` whose `structuredContent` is `unknown`. Run it through the decoders the core already uses for the MCP App's results, so the controller sees the same typed values as before.[^cc-2-1-345-types]

## 4. Redraws

`$.ui.invalidate` redraws at most ten times a second, thirty in the terminal for a shown pane, expanded band and prompt hint. Sooner calls fold into one.[^cc-2-1-345-types] With the store in an atom you rarely need it: writes redraw the readers.

## Pitfalls

- Do not keep the store, or any state a drawing reads, in module memory. A hot reload loses it.[^cc-2-1-345-reference]
- Do not write from a render hook. `$.state.set` while drawing is denied.[^cc-2-1-345-reference]
- Keep the reducer pure: `update` may run it again when the version moved under it.[^cc-2-1-345-reference]
- Do not write from a value a handler captured at draw time. Let `update` read the current value.[^cc-2-1-345-reference]
- Read time through the scheduler port, backed by `await $.clock.now()`, so `mock.clock` controls it under `claude plugin test`. See [$.clock](/api/clock.md).[^cc-2-1-345-types]
- A port written for the browser that calls `setTimeout`, `requestAnimationFrame`, `window` or `document` fails here. Find those calls in the core before you port.[^cc-2-1-345-types]
- Give every key action a Button. `ui.key` is raised in the terminal only, and never in a full pane.[^cc-2-1-345-types]

## Related

- [Pane: a region beside the chat](/ui/pane.md)
- [Atoms and redraws](/state/atoms.md)
- [$.mcp: call and connect MCP servers](/api/mcp.md)
- [The $ interface and the module's sandbox](/anatomy/dollar-interface.md)

[^cc-2-1-345-reference]: Claude Code 2.1.345, plugin-authoring reference.md: the hooks module's files (line 14) and state a drawing draws from (line 212).
[^cc-2-1-345-types]: Claude Code 2.1.345, types/claude-code.d.ts: the module header, the `global` block, `Shaped`, `$.ui.invalidate`, `$.ui.copy`, `$.ui.focus`, `$.mcp`, `McpToolResult`, `$.clock`, `RenderPropsOf['Pane']` and `'ui.key'`.
[^cc-2-1-345-examples]: Claude Code 2.1.345, plugin-authoring examples/pane.tsx.

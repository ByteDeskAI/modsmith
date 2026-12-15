---
type: Reference
title: "$.clock: time and timers"
description: "How a mod reads the time and runs work later or on an interval with $.clock, and what happens to its timers at a reload."
tags: [mods, api, clock, timers]
status: draft
generated:
  by: "process:claude-opus-5-5"
  at: "2026-12-15T12:00:00Z"
stale_after: "2027-03-15T12:00:00Z"
source_tier: T1
stability: stable
verified_on: "2.1.337"
sources:
  - id: cc-2-1-337-types
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.337#plugin-authoring/types/claude-code.d.ts
  - id: cc-2-1-337-reference
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.337#plugin-authoring/reference.md
  - id: cc-2-1-345-reference
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.345#plugin-authoring/reference.md
  - id: cc-2-1-345-types
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.345#plugin-authoring/types/claude-code.d.ts
  - id: official-claude-security-0-13-1
    resource: https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-security
  - id: official-theme-examples-0-6-0
    resource: https://github.com/anthropics/claude-plugins-official/tree/main/plugins/theme-examples
---

# $.clock: time and timers

Use `$.clock` for the time and for work that runs later or repeatedly: polling a file, refreshing a status line, ending a preview. A hook's own dispatch is short, so work that outlives it belongs on a timer started from `session.start`.[^cc-2-1-337-reference]

## Methods

| Call | Returns |
| --- | --- |
| `now()` | `Promise<number>`: milliseconds since the epoch |
| `sleep(ms, { signal? })` | resolves after `ms`; rejects at once when `signal` aborts |
| `after(ms, fn)` | `Timer`: runs `fn` once after `ms` |
| `every(ms, fn)` | `Timer`: runs `fn` every `ms` (at least 1) until cancelled |

`Timer` has one method, `cancel()`; a cancelled timer never fires again. Each call is dispatched as an event through the host (`clock.now`, `clock.sleep`, `clock.after`, `clock.every`), and `fn` runs in the mod's own environment.[^cc-2-1-337-types]

```ts
on("session.start", async ($, e, next) => {
  $.clock.every(5000, async () => {
    const queue = await $.fs.list("jobs/queue")
    $.ui.status(queue.length ? `${queue.length} jobs waiting` : undefined)
  })
  return next(e)
})
```

Anthropic's claude-security mod drives its live scan view from `every`, and theme-examples ends a preview with `after`.[^official-claude-security-0-13-1][^official-theme-examples-0-6-0]

## Limits

- `sleep` counts against the hook's budget, unlike every other `$` call. Pass `next.signal` so the wait ends with its dispatch.[^cc-2-1-337-types]
- A refused period ends an `every` interval; a refused `after` never runs `fn`.[^cc-2-1-337-types]

## Work that outlives a hook

A hook runs inside one dispatch, and `next.signal` aborts when that dispatch is abandoned. Start work meant to outlive it from `session.start`, and keep it going with `$.clock.every` or `$.clock.after`.[^cc-2-1-345-reference]

When the hooks worker is lost, the engine runs the `session.start` hook again in a fresh copy of the mod:[^cc-2-1-345-reference]

- A `$.prompt.submit`, `$.command.run` or `$.agent.spawn` made while the hook still ran is not made twice. The second call, with the same input, resolves to the first call's result.
- One made after the hook returned, such as from a later timer or a continuation, is made again.

Two more limits on work a hook leaves running:

- A timer that outlives its hook reads the session's directory from `$.session.cwd()`. If you need the directory the hook saw (a subagent's own), read it inside the hook and keep the value.[^cc-2-1-345-types]
- In a `session.end` hook with reason `unload`, `$` answers only until the hook returns or its time bound passes.[^cc-2-1-345-types]

## Testing time

Under `claude plugin test`, `mock.clock(on, { now })` from `claude-code/testing` answers `$.clock` from a clock in memory. It moves only when the test moves it.[^cc-2-1-345-types]

- `now()` is what `$.clock.now()` resolves beneath the mod.
- `advance(ms)` and `set(ms)` move the clock, resolving each due `sleep`, `after` and `every` in order.
- `settle()` lets work already under way run without moving the clock.
- `sleep(ms)` lets a hook of the test's own answer late.

Read "now" from `await $.clock.now()` in code you want to test. The types say nothing about `Date.now()` under `mock.clock`, so do not rely on it. See [What a plugin test holds](/testing/plugin-test.md).

## Pitfalls

- A hot reload stops `every` at once. `after` and `sleep` wait until the hooks the old copy still has running have settled, so a loop made from `after` keeps going until the old copy is unloaded.[^cc-2-1-337-types]
- If the engine replaces the mod's copy without a change (the hooks worker was lost), timers and module variables are gone; `session.start` runs again in the fresh copy.[^cc-2-1-337-reference]
- A `turn.step` generator that polls with `sleep` pays every sleep from its one budget.[^cc-2-1-337-reference]

[^cc-2-1-337-types]: Claude Code 2.1.337 `types/claude-code.d.ts`.
[^cc-2-1-337-reference]: Claude Code 2.1.337 `reference.md`.
[^cc-2-1-345-reference]: Claude Code 2.1.345 `reference.md`, "Work that outlives a dispatch".
[^cc-2-1-345-types]: Claude Code 2.1.345 `types/claude-code.d.ts`: `$.session.cwd`, `session.end`'s `unload` reason, and `Mock.clock` and `MockClock` in `claude-code/testing`.
[^official-claude-security-0-13-1]: claude-security 0.13.1, `hooks/live/register.js`.
[^official-theme-examples-0-6-0]: theme-examples 0.6.0, `hooks/register.tsx`.

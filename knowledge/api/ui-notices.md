---
type: Reference
title: "$.ui status, toast, log, notify and copy"
description: "The $.ui calls that show a short message without drawing: a status line, a toast, a transcript or debug line, a dialog notice and a native notification; and $.ui.copy, which puts text on a surface's clipboard."
tags: [mods, api, ui, status, toast, notifications]
status: draft
generated:
  by: "process:claude-opus-5-5"
  at: "2026-12-15T14:00:00Z"
stale_after: "2027-03-15T14:00:00Z"
source_tier: T1
stability: stable
verified_on: "2.1.337"
changed_in: ["2.1.295", "2.1.333", "2.1.335"]
sources:
  - id: cc-2-1-337-types
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.337#plugin-authoring/types/claude-code.d.ts
  - id: cc-2-1-337-reference
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.337#plugin-authoring/reference.md
  - id: cc-2-1-337-skill
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.337#plugin-authoring/SKILL.md
  - id: cc-2-1-345-reference
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.345#plugin-authoring/reference.md
  - id: cc-2-1-345-types
    resource: https://www.npmjs.com/package/@anthropic-ai/claude-code/v/2.1.345#plugin-authoring/types/claude-code.d.ts
  - id: claude-code-changelog
    resource: https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md
---

# $.ui status, toast, log, notify and copy

These calls show a message with no `ui.render` hook. You can call them from any hook, and none starts a turn or reaches the model.[^cc-2-1-337-skill][^cc-2-1-337-reference]

## Methods

| Call | Shows | Returns |
| --- | --- | --- |
| `status(text \| undefined)` | this plugin's one pinned line under the prompt; `undefined` clears it | `void` |
| `toast(text \| undefined, options?)` | a small box for a few seconds, or a line on the notification bar | `void` |
| `log(text, { to? })` | a dim line in the transcript, or with `to: "debug"` the debug log alone | `void` |
| `notice(tool_use_id, text \| undefined)` | one line beside the open permission dialog of that call | `void` |
| `notify(text, { title?, key?, ... })` | a native notification through the person's own channel | `{ isSent: true, channel }` or `{ isSent: false, reason }` |
| `cancelNotify(key)` | takes back one of this plugin's notifications | `{ isSent }` |

[^cc-2-1-337-types]

```ts
on("turn.complete", async ($, e, next) => {
  const done = await next(e)
  $.ui.status(undefined)
  $.ui.toast("Turn finished", { timeoutMs: 2500 })
  return done
})
```

## Toast options

`timeoutMs` sets how long a toast stays (default 4000). `place: "bar"` draws one line on the notification bar with no plugin name. Only with `place: "bar"`, `key` names the line so a later toast replaces it, and `priority` (`low` or `medium`) ranks it. `toast(undefined, { place: "bar", key })` removes that line.[^cc-2-1-337-types]

## Notify results

`notify` runs the person's classic `Notification` hooks first, then their `preferredNotifChannel`. A failed send has `reason` `disabled`, `no-channel`, `no-surface` or `refused`. Channel `terminal_bell` means a bell alone, with no text shown.[^cc-2-1-337-reference]

## Copy to the clipboard: `$.ui.copy`

`$.ui.copy({ text, surface })` puts `text` on the clipboard of a surface the session draws on.[^cc-2-1-345-reference][^cc-2-1-345-types]

- `surface` names which one. A press hook passes `e.surface`. Left out, it is the session's first surface.
- On the terminal it uses the machine's clipboard tool and OSC 52. OSC 52 is not sent in a VTE terminal once the tool has started, nor ever to VTE before 0.53.
- It resolves `{ isCopied: true }`, or `{ isCopied: false, reason }`.

| `reason` | Means |
| --- | --- |
| `no-clipboard` | No clipboard tool ran and OSC 52 was not written, or a remote surface's app declined or was not asked. |
| `unanswered` | An app was asked and none answered. The text may have landed. |
| `no-surface` | Nothing is drawing (a `-p` run, the SDK), or the named surface is not attached. |
| `refused` | A hook above the caller answered without copying. |

These four reasons are the whole set.[^cc-2-1-345-types]

The call is raised as the event `ui.copy`, carrying the target `surface`, so another hook may rewrite, refuse or take it.[^cc-2-1-345-reference]

```tsx
<Button key="copy-path" onPress={press => $.ui.copy({ text: path, surface: press.surface })}>Copy path</Button>
```

## Limits

- The terminal draws the first 2000 characters of a status, toast or log line; a remote surface draws 10000.[^cc-2-1-337-types]
- One status line per plugin; the next call replaces it.[^cc-2-1-337-types]
- A `notice` call for a dialog that is not open is refused.[^cc-2-1-337-types]
- `notify` has no rate limit. In a `-p` run, the SDK or the desktop app with no terminal, only the hooks run.[^cc-2-1-337-types]

## Pitfalls

- While a pane opened with `holdToasts` shows, toasts wait undrawn; past 50 waiting, older ones drop.[^cc-2-1-337-types]
- Await `notify` before `cancelNotify`; a cancel sent first takes back nothing.[^cc-2-1-337-types]
- `place`, `key` and `priority` arrived in 2.1.333. Since 2.1.295 an organization's toasts show ahead of other mods' toasts, and 2.1.335 stopped a toast pushing a warning off the bar.[^claude-code-changelog]

[^cc-2-1-337-types]: Claude Code 2.1.337 `types/claude-code.d.ts`.
[^cc-2-1-337-reference]: Claude Code 2.1.337 `reference.md`.
[^cc-2-1-337-skill]: Claude Code 2.1.337 `SKILL.md`.
[^cc-2-1-345-reference]: Claude Code 2.1.345 `reference.md`: `$.ui.copy`.
[^cc-2-1-345-types]: Claude Code 2.1.345 `types/claude-code.d.ts`: `$.ui.copy`, `UiCopyArgs` and `UiCopyResult`.
[^claude-code-changelog]: Claude Code changelog.

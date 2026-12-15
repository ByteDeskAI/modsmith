---
type: Reference
title: "Key chords with ui.key"
description: "How a ui.key hook gets a key pressed in the terminal at the prompt, in a pane or in the band ahead of any other handler, when it is not raised, and why every key action also needs a Button."
tags: [mods, ui, events, ui.key, keyboard]
status: draft
generated:
  by: "process:claude-opus-5-5"
  at: "2026-12-15T12:00:00Z"
stale_after: "2027-03-15T12:00:00Z"
source_tier: T1
stability: stable
verified_on: "2.1.337"
since: "2.1.333"
changed_in: ["2.1.337"]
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

# Key chords with ui.key

In the terminal, `ui.key` sees keys pressed at the prompt, in a `Pane` or in the band, except those listed under "When it is not raised". It runs before any on-screen element handles the key. It is raised in the terminal only, and never in a full pane.[^cc-2-1-345-types] Use it to add a chord for your mod or to remap a key inside your own pane. It arrived in 2.1.333.[^claude-code-changelog]

## What the hook reads

`e` is the key as a `Client`'s `onKey` spells it (`escape` and `space` included), plus:[^cc-2-1-337-types]

- `component`: `Pane`, `AbovePrompt` or `Prompt`.
- `requestId`: the pane's id, the band's id, or `site:prompt`.
- `plugin`: whose element holds the ring, or who opened the pane. Absent at the prompt.
- `action`: what the key is bound to there, such as `chat:submit`, if anything.

A chord that ends in a letter and that nothing binds arrives as one key, spelled whole: `ctrl+x c`. Its first key must start some bound chord. Unbound chords arrived in 2.1.337.[^claude-code-changelog]

## Three answers

| Answer | Effect |
| --- | --- |
| `next(e)` | The key goes on as normal. |
| `next({ ...e, action })` | Another action runs in its place. |
| `{}` with no `next` | Your hook takes the key. |

At the prompt an `action` may be rewritten to editing, history, autocomplete or scroll actions, such as `chat:newline` or `scroll:pageDown`. In a pane or the band it may be rewritten to band moves or pane actions such as `pane:scrollDown` or `pane:grow`. Any other action fails the hook.[^cc-2-1-337-types]

```ts
on('ui.key', { component: 'Prompt', key: 'ctrl+x c' }, async ($, e) => {
  await $.ui.open({ id: 'checklist', title: 'Checklist' })
  return {}
})
```

## When it is not raised

`ui.key` is not raised:[^cc-2-1-345-types]

- under the engine's own question, dialog, menu or search, or in an agent's view;
- in a pane or the band while a question waits;
- in a pane seated `full`;
- for Ctrl+C, Ctrl+D, Ctrl+Z, a bound chord, a Cmd key, a paste or keys read at once;
- for a character alone in the prompt box, or Enter on it, that a row above takes as its answer.

Escape is raised, during a turn too; taken, the turn goes on. In a pane or the band, Escape is raised only while the key that closes or folds it is bound.[^cc-2-1-345-types]

A call to `$.ui.open`, `$.ui.ask`, `$.ui.view`, or a `$.ui.scroll` to a transcript row, made before `next`, counts as the person's own input for ten seconds at most, and takes the key.[^cc-2-1-345-types]

## Pitfalls

- A pane on any surface but the terminal gets no `ui.key`, and a full pane gets none anywhere. Give every key action a Button too. To move focus, use `autoFocus` on an element or `$.ui.focus({ requestId, key })`. In a full pane, a `Client` that has the focus hears keys through its module's `onKey`.[^cc-2-1-345-types]

- Answer within 50 ms, `$` calls included. Later input waits, and an unanswered key goes on by itself.[^cc-2-1-337-types]
- A binding the person adds later takes an unbound chord away from you.
- `claude plugin validate` lists mods whose `ui.key` hook may take Enter in the prompt box. Taking Enter blocks sending, so match narrowly.[^claude-code-changelog]
- A Button with `action` set to an engine action is pressed by the person's own chord for it, with no `ui.key` hook needed. See [Buttons and links](/ui/buttons-and-links.md).[^cc-2-1-337-reference]

[^cc-2-1-337-types]: Claude Code 2.1.337, types/claude-code.d.ts: `'ui.key'` and `UiKeyInput`.
[^cc-2-1-337-reference]: Claude Code 2.1.337, plugin-authoring reference.md, "Drawing: ui.render".
[^cc-2-1-345-types]: Claude Code 2.1.345, types/claude-code.d.ts: `'ui.key'` in the event table (line 6061), `autoFocus`, `UiFocusArgs` and `ClientSurface.onKey`.
[^claude-code-changelog]: Claude Code changelog, 2.1.333 and 2.1.337.

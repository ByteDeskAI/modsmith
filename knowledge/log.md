# Change log

## 2026-12-15

Gaps found while porting an MCP App's web view to a mod pane, checked against Claude Code 2.1.345's bundled `plugin-authoring` skill (T1). Edited concepts keep `verified_on: "2.1.337"`; only their new lines cite 2.1.345.

- **Added:** `ui/pattern-port-web-view`, verified on 2.1.345: import the DOM-free core, keep the store in an atom, and one `$` adapter per port.
- **Added:** sources `cc-2-1-345-reference`, `cc-2-1-345-types` and `cc-2-1-345-examples`.
- **Fixed:** `ui/ui-key` said the hook sees every key press. It lists the exceptions now, and says a desktop, mobile or full pane gets no `ui.key`. The 2.1.337 types said the same, so the concept was wrong, not stale.
- **Fixed:** `api/ui-view-and-keys` said no glob hears `ui.key`. A plugin the organization seats can, for a key another hook names. Also wrong in 2.1.337.
- **Updated (missing facts, present in 2.1.337 too):** `anatomy/dollar-interface` (the full list of globals, no timers, no `eval`), `api/clock` (work that outlives a hook, testing time with `mock.clock`), `api/mcp` (call your own plugin's server), `anatomy/matchers` (globs and `ui.key`), `api/ui-notices` (`$.ui.copy`), `testing/plugin-test` (`mock.clock` and `$.clock.now()`), `ui/pane` (`anchoredEdges`).
- **Updated (changed between 2.1.337 and 2.1.345):** `ui/pane-layout`. A `Box` around the scrolling `Box` now ignores `height`, `minHeight`, `position`, `flexWrap` and percentage heights. 2.1.337 said to set no height around it.
- **Linked:** `state/atoms`, `ui/pane`, `api/mcp` and `anatomy/dollar-interface` to the new pattern.
- **Fixed after review:** `api/ui-notices` lists all four `$.ui.copy` reasons now, adding `refused` (a hook above answered without copying), and `no-surface` covers a named surface that is not attached. `api/ui-panes` and `api/index` point to ui-notices for the clipboard. `sources/cc-2-1-345-examples` says what the nine files are: five hooks modules, two state contracts and two tests. `ui/pattern-port-web-view` puts its hook inside `register`. `anatomy/dollar-interface` cites the whole `global` block (lines 24120-24363).

## 2026-12-08

- **Creation:** concepts from Claude Code 2.1.337's bundled `plugin-authoring` skill (T1), the Claude Code changelog through 2.1.340 (T2) and Anthropic's official example plugins (T3). Every concept is `status: draft`, written by a process, with no person's `verified` yet.

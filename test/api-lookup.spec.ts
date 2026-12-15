// The live types finder and lookup against the layout of the 2.1.345 types
// file: globals, the claude-code/testing module, unexported types, member
// paths, the build named on line 1, plugin-dir folders, and the staleness
// note on knowledge answers.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, it } from "node:test";

import { compareBuilds } from "../src/server/api/version.ts";
import { extractNames, findTypesFile, loadTypes, lookup } from "../src/server/api/types.ts";
import { fixture, harness } from "./helpers.ts";

const port = fixture("types/port.d.ts");
const portFile = { path: "/fake/claude-code.d.ts", build: "9.9.9", text: port };

/** A fresh empty folder, so a test never reads the real machine. */
const empty = (): string => mkdtempSync(join(tmpdir(), "modsmith-types-"));

describe("api lookup: globals and the test kit", () => {
  it("finds a global declared in the nested global block", () => {
    const hit = lookup(port, "structuredClone");
    assert.equal(hit?.kind, "global");
    assert.match(hit?.declaration ?? "", /function structuredClone<T>\(value: T\): T/);
    assert.match(hit?.doc ?? "", /A deep copy\./);
    assert.equal(lookup(port, "performance")?.kind, "global");
  });

  it("finds names in the claude-code/testing module, tagged with the module", () => {
    const mock = lookup(port, "mock");
    assert.equal(mock?.kind, "testing");
    assert.equal(mock?.module, "claude-code/testing");
    assert.match(mock?.declaration ?? "", /export const mock: Mock;/);
    const clock = lookup(port, "MockClock");
    assert.equal(clock?.kind, "testing");
    assert.match(clock?.declaration ?? "", /now: \(\) => number;/);
  });

  it("answers that a common host global is not one here, with the global block's doc", () => {
    for (const name of ["setTimeout", "requestAnimationFrame"]) {
      const hit = lookup(port, name);
      assert.equal(hit?.kind, "not-global", name);
      assert.match(hit?.doc ?? "", /these and no others/);
    }
    assert.equal(lookup(port, "notAThing"), null);
  });

  it("api_lookup shows a not-global answer as a result, not a refusal", async () => {
    const h = await harness({ types: portFile });
    const r = await h.call("api_lookup", { name: "setTimeout" });
    assert.equal(r.isError, false);
    assert.match(r.text, /setTimeout is not a global/);
    const g = await h.call("api_lookup", { name: "structuredClone" });
    assert.match(g.text, /structuredClone \(global\)/);
    assert.doesNotMatch(g.text, /new since modsmith/);
    const t = await h.call("api_lookup", { name: "mock" });
    assert.match(t.text, /claude-code\/testing/);
  });
});

describe("api lookup: unexported types and member paths", () => {
  it("finds an unexported two-space type, every branch of a union", () => {
    const hit = lookup(port, "McpConnectResult");
    assert.equal(hit?.kind, "type");
    assert.match(hit?.declaration ?? "", /isConnected: true;/);
    assert.match(hit?.declaration ?? "", /isConnected: false;/);
    assert.match(hit?.declaration ?? "", /reason: 'unlisted' \| 'failed';/);
  });

  it("lists unexported types among the type names", () => {
    const names = extractNames(port, "9.9.9");
    assert.ok(names.exports.includes("McpConnectResult"));
    assert.ok(names.exports.includes("RenderPropsOf"));
  });

  it("reads one member of a type by path", () => {
    const hit = lookup(port, "RenderPropsOf.Pane");
    assert.equal(hit?.kind, "member");
    assert.equal(hit?.name, "RenderPropsOf.Pane");
    assert.match(hit?.declaration ?? "", /bodyColumns: number;/);
    assert.match(hit?.declaration ?? "", /placement: 'dock' \| 'full';/);
    assert.doesNotMatch(hit?.declaration ?? "", /AskUserQuestion/);
    assert.match(hit?.doc ?? "", /A pane's own props\./);
  });

  it("walks two levels, through an interface's extends", () => {
    const hit = lookup(port, "EngineInterface.ui.open");
    assert.equal(hit?.kind, "member");
    assert.match(hit?.declaration ?? "", /open: \(pane: PaneOpenArgs\) => Promise<UiOpenResult>;/);
    assert.match(hit?.doc ?? "", /Opens a pane\./);
    assert.equal(lookup(port, "RenderPropsOf.Nope"), null);
  });

  it("returns a long member whole, and cuts a long type with the member paths to ask for", () => {
    const member = lookup(port, "RenderPropsOf.AskUserQuestion");
    assert.match(member?.declaration ?? "", /q35: string;/);
    assert.equal(member?.note, undefined);
    const whole = lookup(port, "RenderPropsOf");
    assert.doesNotMatch(whole?.declaration ?? "", /bodyColumns/);
    assert.match(whole?.note ?? "", /RenderPropsOf\.AskUserQuestion/);
    assert.match(whole?.note ?? "", /RenderPropsOf\.Pane/);
  });

  it("api_lookup says where a long type was cut", async () => {
    const h = await harness({ types: portFile });
    const r = await h.call("api_lookup", { name: "RenderPropsOf" });
    assert.match(r.text, /RenderPropsOf\.Pane/);
    const m = await h.call("api_lookup", { name: "RenderPropsOf.Pane" });
    assert.match(m.text, /RenderPropsOf\.Pane \(member\)/);
    assert.match(m.text, /bodyColumns/);
  });
});

describe("finding the types file", () => {
  it("takes the build from the file's first line, not the CLI's version", async () => {
    const dir = empty();
    const file = join(dir, "claude-code.d.ts");
    writeFileSync(file, "// Written by Claude Code 9.9.9.\ndeclare module 'claude-code' {\n}\n");
    const f = await findTypesFile({ env: { MODSMITH_TYPES_FILE: file }, build: "1.0.0", roots: [], devModsRoot: empty(), home: empty() });
    assert.equal(f?.build, "9.9.9");
  });

  it("finds the types laid in a CLAUDE_CODE_PLUGIN_DIRS folder", async () => {
    const dir = empty();
    const typesDir = join(dir, ".claude-plugin", "types", "claude-code");
    mkdirSync(typesDir, { recursive: true });
    writeFileSync(join(typesDir, "index.d.ts"), "// Written by Claude Code 8.8.8.\n");
    const f = await findTypesFile({ env: { CLAUDE_CODE_PLUGIN_DIRS: [empty(), dir].join(delimiter) }, roots: [], devModsRoot: empty(), home: empty() });
    assert.equal(f?.path, join(typesDir, "index.d.ts"));
    assert.equal(f?.build, "8.8.8");
  });

  it("expands a leading ~ in CLAUDE_CODE_PLUGIN_DIRS", async () => {
    const home = empty();
    const typesDir = join(home, "mods", "a", ".claude-plugin", "types", "claude-code");
    mkdirSync(typesDir, { recursive: true });
    writeFileSync(join(typesDir, "index.d.ts"), "declare module 'claude-code' {\n}\n");
    const f = await findTypesFile({ env: { CLAUDE_CODE_PLUGIN_DIRS: "~/mods/a" }, build: "7.7.7", roots: [], devModsRoot: empty(), home });
    assert.equal(f?.path, join(typesDir, "index.d.ts"));
    // No "Written by" line: the build falls back to the CLI's version.
    assert.equal(f?.build, "7.7.7");
  });

  it("finds nothing in empty folders", async () => {
    assert.equal(await findTypesFile({ env: {}, roots: [empty()], devModsRoot: empty(), home: empty() }), null);
  });

  it("the no-types refusal names the installed CLI's build", async () => {
    const h = await harness({ types: null, exec: { "claude --version": { stdout: "2.1.347 (Claude Code)\n" } } });
    const r = await h.call("api_lookup", { name: "$.ui" });
    assert.equal(r.isError, true);
    assert.match(r.text, /2\.1\.347/);
    assert.match(r.text, /MODSMITH_TYPES_FILE/);
  });

  it("api tools name both builds when the types and the CLI differ", async () => {
    const h = await harness({ types: portFile, exec: { "claude --version": { stdout: "2.1.347 (Claude Code)\n" } } });
    const r = await h.call("api_lookup", { name: "structuredClone" });
    assert.match(r.text, /types from 9\.9\.9; `claude` on PATH is 2\.1\.347/);
    const d = await h.call("api_drift");
    assert.match(d.text, /types from 9\.9\.9; `claude` on PATH is 2\.1\.347/);
  });
});

describe("builds", () => {
  it("compares builds part by part", () => {
    assert.ok(compareBuilds("2.1.345", "2.1.337") > 0);
    assert.ok(compareBuilds("2.1.337", "2.1.345") < 0);
    assert.equal(compareBuilds("2.1.10", "2.1.10"), 0);
    assert.ok(compareBuilds("2.10.0", "2.9.99") > 0);
  });
});

describe("knowledge staleness note", () => {
  it("kb_read says when a concept was checked on an older build than the installed one", async () => {
    const h = await harness({ types: portFile });
    const r = await h.call("kb_read", { id: "api/audio" });
    assert.match(r.text, /Checked on 2\.1\.337; installed 9\.9\.9\. Confirm names with api_lookup\./);
  });

  it("kb_search says once how many hits are older than the installed build", async () => {
    const h = await harness({ types: portFile });
    const r = await h.call("kb_search", { query: "play a sound", limit: 3 });
    assert.match(r.text, /\d+ of these were checked on an older build than the installed 9\.9\.9\./);
    assert.equal(r.text.match(/older build than the installed/g)?.length, 1);
  });

  it("adds no note when no types file is found", async () => {
    const h = await harness({ types: null });
    assert.doesNotMatch((await h.call("kb_read", { id: "api/audio" })).text, /Confirm names with api_lookup/);
    assert.doesNotMatch((await h.call("kb_search", { query: "play a sound", limit: 3 })).text, /older build than the installed/);
  });
});

describe("api_drift with many differences", () => {
  it("keeps its data within the view budget and gives the full counts", async () => {
    // Against the shipped manifest, a small types file "removes" hundreds of names.
    const h = await harness({ types: portFile });
    const r = await h.raw("api_drift");
    assert.notEqual(r.isError, true);
    const data = r.structuredContent as { removed: string[]; removedTotal?: number };
    assert.ok(JSON.stringify(data).length < 20_000);
    assert.ok((data.removedTotal ?? 0) > data.removed.length);
    const text = r.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
    assert.match(text, new RegExp(`${data.removedTotal} removed`));
  });
});

describe("api_drift budget with both lists long", () => {
  it("cuts both lists to fit the view and keeps the full counts", async () => {
    const name = (k: string, i: number): string => `LongGeneratedTypeName${k}ForTheDriftBudgetTest${String(i).padStart(4, "0")}`;
    const lines = Array.from({ length: 300 }, (_, i) => `  export type ${name("Live", i)} = string;`);
    const text = `// Written by Claude Code 9.9.9.\ndeclare module 'claude-code' {\n${lines.join("\n")}\n}\n`;
    const manifest = { build: "9.9.8", nouns: {}, events: [], exports: Array.from({ length: 300 }, (_, i) => name("Old", i)) };
    const h = await harness({ types: { path: "/fake/claude-code.d.ts", build: "9.9.9", text }, manifest });
    const r = await h.raw("api_drift");
    assert.notEqual(r.isError, true);
    const data = r.structuredContent as { added: string[]; removed: string[]; addedTotal?: number; removedTotal?: number };
    assert.ok(JSON.stringify(data).length < 20_000);
    assert.equal(data.addedTotal, 300);
    assert.equal(data.removedTotal, 300);
  });
});

describe("staleness note on the local server's own finder", () => {
  it("reads the live build from MODSMITH_TYPES_FILE's first line when no types are injected", async () => {
    const file = join(empty(), "claude-code.d.ts");
    writeFileSync(file, "// Written by Claude Code 9.9.9.\ndeclare module 'claude-code' {\n}\n");
    const h = await harness({ liveTypes: true, env: { MODSMITH_TYPES_FILE: file } });
    const r = await h.call("kb_read", { id: "api/audio" });
    assert.match(r.text, /Checked on 2\.1\.337; installed 9\.9\.9\./);
  });
});

describe("long doc comments", () => {
  it("says when a doc comment was cut, and not when it fits", async () => {
    const long = Array.from({ length: 120 }, (_, i) => `   * Sentence number ${i} of a long doc comment about the type.`).join("\n");
    const text = `declare module 'claude-code' {\n  /**\n${long}\n   */\n  export type Big = string;\n  /** Short. */\n  export type Small = string;\n}\n`;
    const h = await harness({ types: { path: "/fake/claude-code.d.ts", build: "9.9.9", text } });
    assert.match((await h.call("api_lookup", { name: "Big" })).text, /Doc comment cut at 4,000 characters/);
    assert.doesNotMatch((await h.call("api_lookup", { name: "Small" })).text, /Doc comment cut/);
  });
});

describe("finding the types file: more sources", () => {
  it("prefers the running build among bundled skills over a newer one", async () => {
    const root = empty();
    for (const build of ["2.1.300", "2.1.400"]) {
      const dir = join(root, "bundled-skills", build, "h", "plugin-authoring", "types");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "claude-code.d.ts"), "declare module 'claude-code' {\n}\n");
    }
    const exact = await findTypesFile({ env: {}, build: "2.1.300", roots: [root], devModsRoot: empty(), home: empty() });
    assert.equal(exact?.build, "2.1.300");
    const newest = await findTypesFile({ env: {}, build: "2.1.999", roots: [root], devModsRoot: empty(), home: empty() });
    assert.equal(newest?.build, "2.1.400");
  });

  it("falls back to a loaded mod's types under dev-mods", async () => {
    const devMods = empty();
    const typesDir = join(devMods, "session-1", "my-mod", ".claude-plugin", "types", "claude-code");
    mkdirSync(typesDir, { recursive: true });
    writeFileSync(join(typesDir, "index.d.ts"), "// Written by Claude Code 6.6.6.\n");
    const f = await findTypesFile({ env: {}, roots: [], devModsRoot: devMods, home: empty() });
    assert.equal(f?.path, join(typesDir, "index.d.ts"));
    assert.equal(f?.build, "6.6.6");
  });

  it("expands a leading ~\\ in CLAUDE_CODE_PLUGIN_DIRS, as written on Windows", async () => {
    const home = empty();
    const typesDir = join(home, "mods", ".claude-plugin", "types", "claude-code");
    mkdirSync(typesDir, { recursive: true });
    writeFileSync(join(typesDir, "index.d.ts"), "declare module 'claude-code' {\n}\n");
    const f = await findTypesFile({ env: { CLAUDE_CODE_PLUGIN_DIRS: "~\\mods" }, roots: [], devModsRoot: empty(), home });
    assert.equal(f?.path, join(typesDir, "index.d.ts"));
  });

  it("reads CLAUDE_CODE_PLUGIN_DIRS from the env block of ~/.claude/settings.json", async () => {
    const home = empty();
    const typesDir = join(home, "plug", ".claude-plugin", "types", "claude-code");
    mkdirSync(typesDir, { recursive: true });
    writeFileSync(join(typesDir, "index.d.ts"), "declare module 'claude-code' {\n}\n");
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ env: { CLAUDE_CODE_PLUGIN_DIRS: "~/plug" } }));
    const f = await findTypesFile({ env: {}, roots: [], devModsRoot: empty(), home });
    assert.equal(f?.path, join(typesDir, "index.d.ts"));
  });

  it("lets the process env win over settings.json, and ignores a settings file that is not JSON", async () => {
    const home = empty();
    const typesDir = join(home, "fromenv", ".claude-plugin", "types", "claude-code");
    mkdirSync(typesDir, { recursive: true });
    writeFileSync(join(typesDir, "index.d.ts"), "declare module 'claude-code' {\n}\n");
    mkdirSync(join(home, ".claude"), { recursive: true });
    writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ env: { CLAUDE_CODE_PLUGIN_DIRS: "~/nothing-here" } }));
    const f = await findTypesFile({ env: { CLAUDE_CODE_PLUGIN_DIRS: "~/fromenv" }, roots: [], devModsRoot: empty(), home });
    assert.equal(f?.path, join(typesDir, "index.d.ts"));
    writeFileSync(join(home, ".claude", "settings.json"), "{ not json");
    assert.equal(await findTypesFile({ env: {}, roots: [], devModsRoot: empty(), home }), null);
  });
});

describe("types files with CRLF line endings", () => {
  const crlf = port.replace(/\r?\n/g, "\r\n");

  it("lookup and extractNames read a CRLF file as they read an LF one", () => {
    assert.equal(lookup(crlf, "structuredClone")?.kind, "global");
    assert.deepEqual(extractNames(crlf), extractNames(port));
  });

  it("loadTypes hands back LF text", async () => {
    const dir = empty();
    const file = join(dir, "claude-code.d.ts");
    writeFileSync(file, crlf);
    const t = await loadTypes({ env: { MODSMITH_TYPES_FILE: file }, roots: [], devModsRoot: empty(), home: empty() });
    assert.equal(t?.text.includes("\r"), false);
    assert.equal(lookup(t?.text ?? "", "structuredClone")?.kind, "global");
  });
});

describe("api tools with no installed CLI build", () => {
  it("api_lookup and api_drift answer without a builds-differ line when claude --version fails", async () => {
    const h = await harness({ types: portFile, exec: { "claude --version": { code: 127, stdout: "" } } });
    const r = await h.call("api_lookup", { name: "structuredClone" });
    assert.equal(r.isError, false);
    assert.doesNotMatch(r.text, /`claude` on PATH/);
    const d = await h.call("api_drift");
    assert.equal(d.isError, false);
    assert.doesNotMatch(d.text, /`claude` on PATH/);
  });
});

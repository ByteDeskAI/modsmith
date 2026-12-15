// The live mod API: the types file the user's own Claude Code writes, read at
// runtime. modsmith ships no copy of it (it is Anthropic's text); it ships
// only a manifest of names (src/api/manifest.json), which api_drift compares
// with the live file.

import { open, readFile, readdir, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { BUILD, compareBuilds } from "./version.ts";

export interface ApiNames {
  /** The build the names were read from, such as "2.1.337", or null when unknown. */
  build: string | null;
  nouns: Record<string, string[]>;
  events: string[];
  /** Every top-level type name in the main module, exported or not (the field keeps its old name). */
  exports: string[];
}

export interface TypesFile {
  path: string;
  /** The build that wrote the file: its first line, else its folder, else the CLI's version. */
  build: string | null;
  text: string;
}

/** Where the types file was found, and the build that wrote it. */
export interface FoundTypes {
  path: string;
  build: string | null;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The text with CRLF line ends turned into LF, so every line pattern below matches either. */
const toLf = (s: string): string => s.replace(/\r\n/g, "\n");

/** The text of the first `declare module '<name>'` block, or null when there is none. */
function moduleBlock(dts: string, name: string): string | null {
  const m = new RegExp(`^declare module ['"]${escape(name)}['"] \\{$`, "m").exec(dts);
  if (!m) return null;
  const rest = dts.slice(m.index);
  const end = rest.search(/^\}$/m);
  return end > 0 ? rest.slice(0, end) : rest;
}

/** The text of the main `declare module 'claude-code'` block. */
const mainModule = (dts: string): string => moduleBlock(dts, "claude-code") ?? dts;

/** A top-level declaration of a module: two spaces in, exported or not. */
const TOP_LEVEL = /^\s{2}(?:export )?(?:declare )?(?:type|interface|function|const|class) ([A-Za-z_$][\w$]*)/;

/** The lines of a `{ ... }` block that opens on `lines[start]`, by indentation. */
function blockAt(lines: string[], start: number): string[] {
  const indent = (lines[start]!.match(/^\s*/)?.[0] ?? "").length;
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]!;
    const ind = (l.match(/^\s*/)?.[0] ?? "").length;
    if (l.trim().startsWith("}") && ind === indent) break;
    out.push(l);
  }
  return out;
}

/** Reads the nouns of `$`, the event names and the exported names from a types file. */
export function extractNames(text: string, build: string | null = null): ApiNames {
  const dts = toLf(text);
  const mod = mainModule(dts);
  const lines = mod.split("\n");
  const nouns: Record<string, string[]> = {};
  const events = new Set<string>();
  const exports = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const ex = l.match(TOP_LEVEL);
    if (ex) exports.add(ex[1]!);
    if (/^\s{2}(?:export )?interface CoreEngineInterface\b/.test(l)) {
      const body = blockAt(lines, i);
      const nounIndent = (body.find((b) => /^\s+[a-z][\w$]*\??: \{$/.test(b))?.match(/^\s*/)?.[0] ?? "      ").length;
      for (let j = 0; j < body.length; j++) {
        const nm = body[j]!.match(/^(\s*)([a-z][\w$]*)\??: \{$/);
        if (!nm || nm[1]!.length !== nounIndent) continue;
        const inner = blockAt(body, j);
        const methodIndent = nounIndent + 4;
        nouns[nm[2]!] = [
          ...new Set(
            inner
              .map((x) => x.match(new RegExp(`^\\s{${methodIndent}}(?:readonly )?([A-Za-z_$][\\w$]*)\\??\\s*[:(<]`)))
              .filter((x): x is RegExpMatchArray => x !== null)
              .map((x) => x[1]!),
          ),
        ].sort();
      }
    }
    if (/^\s{2}(?:export )?type (?:Engine|Core|Noun|Op)EventOf = \{$/.test(l)) {
      for (const b of blockAt(lines, i)) {
        const ev = b.match(/^\s{6}'([a-z][\w.-]*)'\??:/);
        if (ev) events.add(ev[1]!);
      }
    }
  }
  // ClassicEventOf maps each classic hook name to `classic.<Name>` through a
  // template, so its keys come from the hook_event_name literals instead.
  if (/type ClassicEventOf = \{/.test(dts)) {
    for (const m of dts.matchAll(/hook_event_name\??:\s*'([A-Za-z]+)'/g)) events.add(`classic.${m[1]}`);
  }
  return { build, nouns, events: [...events].sort(), exports: [...exports].sort() };
}

export interface Drift {
  added: string[];
  removed: string[];
}

const flat = (n: ApiNames): Set<string> =>
  new Set([
    ...Object.entries(n.nouns).flatMap(([noun, ms]) => [`$.${noun}`, ...ms.map((m) => `$.${noun}.${m}`)]),
    ...n.events.map((e) => `event ${e}`),
    ...n.exports.map((e) => `type ${e}`),
  ]);

/** What the live names add to, or remove from, the shipped manifest. */
export function compareNames(shipped: ApiNames, live: ApiNames): Drift {
  const a = flat(shipped);
  const b = flat(live);
  return { added: [...b].filter((x) => !a.has(x)).sort(), removed: [...a].filter((x) => !b.has(x)).sort() };
}


async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

async function dirs(p: string): Promise<string[]> {
  try {
    return (await readdir(p, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

/** The build a types file names on its first line ("// Written by Claude Code 2.1.345."), or null. */
async function headBuild(p: string): Promise<string | null> {
  try {
    const fh = await open(p, "r");
    try {
      const buf = Buffer.alloc(200);
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      const first = buf.subarray(0, bytesRead).toString("utf8").split("\n")[0] ?? "";
      return first.match(/^\/\/ Written by Claude Code (\d+\.\d+\.\d+)\b/)?.[1] ?? null;
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
}

/**
 * A string from the `env` block of <home>/.claude/settings.json, or null when the file,
 * the block or the key is missing, or the file is not JSON. Claude Code reads
 * CLAUDE_CODE_PLUGIN_DIRS from there too (never from a project's settings).
 */
async function settingsEnv(home: string, key: string): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(join(home, ".claude", "settings.json"), "utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || !("env" in parsed)) return null;
  const env: unknown = parsed.env;
  if (typeof env !== "object" || env === null) return null;
  const value: unknown = Object.entries(env).find(([k]) => k === key)?.[1];
  return typeof value === "string" ? value : null;
}

/** The path the engine lays a mod's types at, inside a hot-reloaded plugin folder. */
const laidTypes = (dir: string): string => join(dir, ".claude-plugin", "types", "claude-code", "index.d.ts");

export interface FindOptions {
  env: Record<string, string | undefined>;
  /** The running Claude Code's version, from `claude --version`: preferred among bundled skills, and the fallback build. */
  build?: string | null;
  /** Temp folders holding claude-<uid>/bundled-skills; tests pass their own. */
  roots?: string[];
  /** The dev-mods folder; by default ~/.claude/dev-mods. */
  devModsRoot?: string;
  /** The home folder a leading ~ expands to; by default the user's. */
  home?: string;
}

/**
 * Finds the live types file, in this order:
 *   1. MODSMITH_TYPES_FILE;
 *   2. the bundled plugin-authoring skill a Claude Code process wrote under
 *      <tmp>/claude-<uid>/bundled-skills/<build>/<hash>/plugin-authoring/types/claude-code.d.ts,
 *      preferring the running build, else the newest;
 *   3. the types the engine lays in each CLAUDE_CODE_PLUGIN_DIRS folder, at
 *      .claude-plugin/types/claude-code/index.d.ts (installed plugins get none);
 *      the variable comes from the process env, else the env block of
 *      ~/.claude/settings.json, and a leading ~/ or ~\ is the home folder;
 *   4. a loaded mod's .claude-plugin/types/claude-code/index.d.ts under ~/.claude/dev-mods.
 * The build is read from the file's first line, else the folder name, else options.build.
 * Null when none exists: the skill writes its file only once it has loaded in some session.
 */
export async function findTypesFile(options: FindOptions): Promise<FoundTypes | null> {
  const fallback = options.build ?? null;
  const withBuild = async (path: string, folderBuild: string | null): Promise<FoundTypes> => ({ path, build: (await headBuild(path)) ?? folderBuild ?? fallback });

  const env = options.env["MODSMITH_TYPES_FILE"];
  if (env && (await isFile(env))) return withBuild(env, null);

  const uid = typeof process.getuid === "function" ? process.getuid() : 0;
  const roots = options.roots ?? [...new Set([join("/tmp", `claude-${uid}`), join("/private/tmp", `claude-${uid}`), join(tmpdir(), `claude-${uid}`)])];
  const found: { path: string; build: string }[] = [];
  for (const root of roots) {
    const base = join(root, "bundled-skills");
    for (const build of (await dirs(base)).filter((d) => BUILD.test(d))) {
      for (const hash of await dirs(join(base, build))) {
        const p = join(base, build, hash, "plugin-authoring", "types", "claude-code.d.ts");
        if (await isFile(p)) found.push({ path: p, build });
      }
    }
  }
  if (found.length) {
    const exact = options.build ? found.find((f) => f.build === options.build) : undefined;
    const pick = exact ?? found.sort((a, b) => compareBuilds(b.build, a.build))[0]!;
    return withBuild(pick.path, pick.build);
  }

  const home = options.home ?? homedir();
  const listed = options.env["CLAUDE_CODE_PLUGIN_DIRS"] ?? (await settingsEnv(home, "CLAUDE_CODE_PLUGIN_DIRS")) ?? "";
  const pluginDirs = listed
    .split(delimiter)
    .map((d) => d.trim())
    .filter((d) => d !== "")
    .map((d) => (d === "~" ? home : /^~[\\/]/.test(d) ? join(home, d.slice(2)) : d));
  for (const dir of pluginDirs) {
    const p = laidTypes(dir);
    if (await isFile(p)) return withBuild(p, null);
  }

  const devMods = options.devModsRoot ?? join(home, ".claude", "dev-mods");
  for (const session of await dirs(devMods)) {
    for (const mod of await dirs(join(devMods, session))) {
      const p = laidTypes(join(devMods, session, mod));
      if (await isFile(p)) return withBuild(p, null);
    }
  }
  return null;
}

export async function loadTypes(options: FindOptions): Promise<TypesFile | null> {
  const f = await findTypesFile(options);
  return f ? { ...f, text: toLf(await readFile(f.path, "utf8")) } : null;
}

/** The doc comment that ends right above line `at`, as plain lines. */
function docAbove(lines: string[], at: number): string[] {
  let i = at - 1;
  if (i < 0 || !lines[i]!.trim().endsWith("*/")) return [];
  const out: string[] = [];
  for (; i >= 0; i--) {
    const t = lines[i]!.trim();
    out.unshift(t.replace(/^\/\*\*\s?/, "").replace(/\s?\*\/$/, "").replace(/^\*\s?/, ""));
    if (t.startsWith("/**")) break;
  }
  return out.filter((x, k, a) => !(x === "" && (k === 0 || k === a.length - 1)));
}

/** What a lookup found. */
export type LookupKind = "method" | "noun" | "event" | "type" | "member" | "global" | "testing" | "not-global";

export interface Lookup {
  kind: LookupKind;
  name: string;
  declaration: string;
  doc: string;
  /** The module to import it from, when not 'claude-code' (such as 'claude-code/testing'). */
  module?: string;
  /** Set when the declaration was cut: where, and the member paths to ask for instead. */
  note?: string;
}

/** The module `claude plugin test` files import the test kit from. */
export const TESTING_MODULE = "claude-code/testing";

/** Host globals people reach for that a hooks module does not have. Any other unknown name is a plain miss. */
export const NOT_GLOBALS: readonly string[] = [
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "requestAnimationFrame",
  "queueMicrotask",
  "window",
  "document",
  "process",
  "require",
  "console",
  "fetch",
];

/** A whole type longer than this is cut, with a note naming its members. */
const TYPE_LINES = 40;
/** A member asked for by path is returned whole up to this many lines. */
const MEMBER_LINES = 400;

const indentOf = (l: string): number => (l.match(/^\s*/)?.[0] ?? "").length;
const isComment = (l: string): boolean => /^\s*(?:\/\*\*|\*|\/\/)/.test(l);

/** Opening minus closing brackets on a line of code, ignoring a trailing // comment. */
function depthChange(l: string): number {
  const code = l.replace(/\/\/.*$/, "");
  let d = 0;
  for (const ch of code) {
    if (ch === "{" || ch === "(" || ch === "[") d++;
    else if (ch === "}" || ch === ")" || ch === "]") d--;
  }
  return d;
}

/** The index of the last line of the declaration that starts on `lines[start]`, by bracket depth and indentation. */
function spanEnd(lines: string[], start: number): number {
  const indent = indentOf(lines[start]!);
  let depth = 0;
  for (let i = start; i < lines.length; i++) {
    const l = lines[i]!;
    if (i > start && isComment(l)) continue;
    depth += depthChange(l);
    if (depth > 0) continue;
    const t = l.trimEnd();
    if (/;$/.test(t)) return i;
    if (/[|&=,(:<]$/.test(t)) continue;
    let next = i + 1;
    while (next < lines.length && lines[next]!.trim() === "") next++;
    if (next >= lines.length || indentOf(lines[next]!) <= indent) return i;
  }
  return lines.length - 1;
}

/** The lines of a declaration, without the indentation of its first line. */
const dedent = (lines: string[], start: number, end: number): string[] => {
  const cut = indentOf(lines[start]!);
  return lines.slice(start, end + 1).map((l) => l.slice(Math.min(cut, indentOf(l))));
};

/** The indentation of the members directly inside the declaration at `start`, or -1. */
function memberIndent(lines: string[], start: number, end: number): number {
  const outer = indentOf(lines[start]!);
  for (let i = start + 1; i <= end; i++) {
    const l = lines[i]!;
    if (l.trim() === "" || isComment(l)) continue;
    const ind = indentOf(l);
    if (ind > outer && !/^\s*[}\])]/.test(l)) return ind;
  }
  return -1;
}

const MEMBER = (indent: number, name: string): RegExp => new RegExp(`^\\s{${indent}}(?:readonly )?${escape(name)}\\??\\s*[:(<]`);

/** The names of the members directly inside the declaration at `start`. */
function memberNames(lines: string[], start: number, end: number): string[] {
  const ind = memberIndent(lines, start, end);
  if (ind < 0) return [];
  const names: string[] = [];
  for (let i = start + 1; i <= end; i++) {
    const m = lines[i]!.match(new RegExp(`^\\s{${ind}}(?:readonly )?([A-Za-z_$][\\w$]*)\\??\\s*[:(<]`));
    if (m && !names.includes(m[1]!)) names.push(m[1]!);
  }
  return names;
}

/** The line of a top-level declaration (two spaces in, exported or not) named `name`, or -1. */
const topLevel = (lines: string[], name: string): number =>
  lines.findIndex((l) => new RegExp(`^\\s{2}(?:export )?(?:declare )?(?:type|interface|function|const|class) ${escape(name)}\\b`).test(l));

/** Walks `path` from the declaration at `start`, following an interface's `extends` when a member is not in its own body. */
function walk(lines: string[], start: number, path: string[], seen: Set<string> = new Set()): number {
  if (path.length === 0) return start;
  const end = spanEnd(lines, start);
  const ind = memberIndent(lines, start, end);
  if (ind >= 0) {
    for (let i = start + 1; i <= end; i++) {
      if (MEMBER(ind, path[0]!).test(lines[i]!)) return walk(lines, i, path.slice(1), seen);
    }
  }
  const bases = lines[start]!.match(/\bextends\s+([^{]+)\{?\s*$/)?.[1];
  for (const base of (bases ?? "").split(",").map((b) => b.trim().replace(/<.*$/, ""))) {
    if (!base || seen.has(base)) continue;
    seen.add(base);
    const at = topLevel(lines, base);
    if (at >= 0) {
      const found = walk(lines, at, path, seen);
      if (found >= 0) return found;
    }
  }
  return -1;
}

/** A declaration as a lookup answer, cut at `max` lines with a note naming the member paths to ask for. */
function declarationAt(lines: string[], start: number, name: string, max: number): { declaration: string; note?: string } {
  const end = spanEnd(lines, start);
  const all = dedent(lines, start, end);
  if (all.length <= max) return { declaration: all.join("\n") };
  const members = memberNames(lines, start, end);
  const shown = members.slice(0, 60).map((m) => `${name}.${m}`);
  const more = members.length > shown.length ? ` and ${members.length - shown.length} more` : "";
  return {
    declaration: [...all.slice(0, max), "  …"].join("\n"),
    note: `Cut at ${max} of ${all.length} lines.${shown.length ? ` Ask for one member by path: ${shown.join(", ")}${more}.` : ""}`,
  };
}

/** A type or a member path (`Type.member.member`) in one module's lines. */
function typeOrMember(lines: string[], q: string, module: string | null): Lookup | null {
  if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(q)) return null;
  const [root, ...path] = q.split(".") as [string, ...string[]];
  const at = topLevel(lines, root);
  if (at < 0) return null;
  const hit = walk(lines, at, path);
  if (hit < 0) return null;
  const isMember = path.length > 0;
  const { declaration, note } = declarationAt(lines, hit, q, isMember ? MEMBER_LINES : TYPE_LINES);
  const kind: LookupKind = isMember ? "member" : module ? "testing" : "type";
  return { kind, name: q, declaration, doc: docAbove(lines, hit).join("\n"), ...(module ? { module } : {}), ...(note ? { note } : {}) };
}

/** The `global { … }` block nested in the main module: its line and doc comment, or null. */
function globalBlock(lines: string[]): { start: number; end: number; doc: string } | null {
  const start = lines.findIndex((l) => /^\s{2}global \{$/.test(l));
  if (start < 0) return null;
  return { start, end: spanEnd(lines, start), doc: docAbove(lines, start).join("\n") };
}

/** A name declared in the global block (`var`, `function`, `interface`, `namespace` …), every declaration of it joined. */
function globalNamed(lines: string[], name: string): Lookup | null {
  const g = globalBlock(lines);
  if (!g) return null;
  const ind = memberIndent(lines, g.start, g.end);
  const re = new RegExp(`^\\s{${ind}}(?:declare )?(?:var|let|const|function|class|namespace|interface|type) ${escape(name)}\\b`);
  const starts: number[] = [];
  for (let i = g.start + 1; i < g.end; i++) if (re.test(lines[i]!)) starts.push(i);
  if (starts.length === 0) return null;
  const declaration = starts.map((s) => dedent(lines, s, spanEnd(lines, s)).join("\n")).join("\n\n");
  const doc = starts.map((s) => docAbove(lines, s).join("\n")).find((d) => d !== "") ?? g.doc;
  return { kind: "global", name, declaration, doc };
}

/**
 * Finds, in a types file:
 *   - `$.noun.method` or `$.noun`;
 *   - an event name such as `tool.call`;
 *   - a top-level type of 'claude-code', exported or not, or a member path such as `RenderPropsOf.Pane`;
 *   - a global of a hooks module (`structuredClone`);
 *   - a name of the 'claude-code/testing' module (`mock`, `MockClock`);
 *   - for a common host global the module lacks (`setTimeout`), a "not-global" answer with the global block's doc.
 * Null for anything else.
 */
export function lookup(text: string, query: string): Lookup | null {
  const dts = toLf(text);
  const mod = mainModule(dts);
  const lines = mod.split("\n");
  const dollar = query.trim().startsWith("$.");
  const q = query.trim().replace(/^\$\./, "").replace(/\(\)$/, "");
  // A bare dotted name is an event first ("tool.call"); "$.tool.call" is the method.
  const evLine = dollar ? -1 : lines.findIndex((l) => l.match(/^\s{6}'([a-z][\w.-]*)'\??:/)?.[1] === q);
  if (evLine >= 0) return { kind: "event", name: q, declaration: lines[evLine]!.trim(), doc: docAbove(lines, evLine).join("\n") };

  const core = lines.findIndex((l) => /^\s{2}(?:export )?interface CoreEngineInterface\b/.test(l));
  if (core >= 0 && /^[a-z][\w$]*(\.[A-Za-z_$][\w$]*)?$/.test(q) && !q.includes("-")) {
    const [noun, method] = q.split(".") as [string, string | undefined];
    const nounLine = lines.findIndex((l, i) => i > core && new RegExp(`^\\s{6}${noun}\\??: \\{$`).test(l));
    if (nounLine >= 0) {
      const body = blockAt(lines, nounLine);
      if (!method) {
        const methods = body.map((b) => b.match(/^\s{10}(?:readonly )?([A-Za-z_$][\w$]*)\??\s*[:(<]/)?.[1]).filter((x): x is string => !!x);
        return { kind: "noun", name: `$.${noun}`, declaration: `$.${noun}: { ${[...new Set(methods)].join(", ")} }`, doc: docAbove(lines, nounLine).join("\n") };
      }
      const rel = body.findIndex((b) => new RegExp(`^\\s{10}(?:readonly )?${method.replace(/\$/g, "\\$")}\\??\\s*[:(<]`).test(b));
      if (rel >= 0) {
        const abs = nounLine + 1 + rel;
        const decl: string[] = [];
        for (let i = abs; i < lines.length && decl.length < 30; i++) {
          decl.push(lines[i]!.replace(/^\s{10}/, ""));
          if (/;\s*$/.test(lines[i]!) && (lines[i + 1]?.match(/^\s*/)?.[0].length ?? 0) <= 10) break;
        }
        return { kind: "method", name: `$.${noun}.${method}`, declaration: decl.join("\n"), doc: docAbove(lines, abs).join("\n") };
      }
    }
  }

  const own = typeOrMember(lines, q, null);
  if (own) return own;
  const global = globalNamed(lines, q);
  if (global) return global;
  const testing = moduleBlock(dts, TESTING_MODULE);
  const kit = testing ? typeOrMember(testing.split("\n"), q, TESTING_MODULE) : null;
  if (kit) return kit;
  if (NOT_GLOBALS.includes(q)) {
    return {
      kind: "not-global",
      name: q,
      declaration: `// ${q} is not a global in a hooks module.`,
      doc: globalBlock(lines)?.doc ?? "A hooks module has only the globals its types declare.",
    };
  }
  return null;
}

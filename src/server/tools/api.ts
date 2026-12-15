import * as z from "zod/v4";

import { type ApiData, type ApiEntry, type DriftData, apiDataSchema, driftDataSchema } from "../../contract/mod-views.ts";
import { type ApiNames, type Lookup, compareNames, extractNames, lookup } from "../api/types.ts";
import { type ModsContext, viewSpec } from "../views/context.ts";
import { READ_LOCAL, clip, refusal } from "./common.ts";

/** The refusal when no types file is found, naming the `claude` on PATH when its version is known. */
const noTypes = (cli: string | null): string =>
  `No live mod types file${cli ? ` for ${cli}` : ""} was found. Claude Code writes one when its bundled plugin-authoring skill loads in a session (ask Claude to make a mod, or run /plugin-authoring), or once a mod has loaded. Set MODSMITH_TYPES_FILE to a claude-code.d.ts to point at one directly.`;

/** The `claude --version` build, or null where it is unknown or there is no CLI. */
const cliBuildOf = async (ctx: ModsContext): Promise<string | null> => (ctx.cliBuild ? await ctx.cliBuild() : null);

/** A line naming both builds when the types file and the `claude` on PATH differ; empty when they match or either is unknown. */
const buildsDiffer = (types: string | null, cli: string | null): string[] =>
  types && cli && types !== cli ? [`Note: types from ${types}; \`claude\` on PATH is ${cli}. Answers match the types file.`] : [];

/** "added" when the installed build has a name modsmith's knowledge lacks; null for names the manifest does not track. */
function driftOf(manifest: ApiNames, hit: Lookup): ApiEntry["drift"] {
  const name = hit.name.replace(/^\$\./, "");
  const [noun, method] = name.split(".") as [string, string | undefined];
  let known: boolean;
  switch (hit.kind) {
    case "method":
      known = manifest.nouns[noun]?.includes(method ?? "") ?? false;
      break;
    case "noun":
      known = manifest.nouns[noun] !== undefined;
      break;
    case "event":
      known = manifest.events.includes(hit.name);
      break;
    case "type":
      known = manifest.exports.includes(hit.name);
      break;
    case "member":
      // A member of a tracked type is as old as the knowledge says the type is; the
      // manifest does not record members, and nothing outside 'claude-code' at all.
      known = hit.module !== undefined || manifest.exports.includes(noun);
      break;
    case "global":
    case "testing":
    case "not-global":
      known = true;
      break;
  }
  return known ? null : "added";
}

const entryOf = (manifest: ApiNames, hit: Lookup, docMax: number): ApiEntry => ({
  name: hit.name,
  kind: hit.kind,
  declaration: hit.declaration.length > 1_200 ? `${hit.declaration.slice(0, 1_200)}…` : hit.declaration,
  doc: hit.doc ? clip(hit.doc.replace(/\n{3,}/g, "\n\n"), docMax) : "",
  drift: driftOf(manifest, hit),
});

/** The first sentence of a doc comment, for a one-line list. */
const firstSentence = (doc: string): string => clip(doc.split(/(?<=\.)\s/)[0] ?? doc, 140);

const lookupInput = {
  name: z
    .string()
    .min(1)
    .max(120)
    .describe('A $ method or noun, an event name, a type name (exported or not), a member path such as "RenderPropsOf.Pane", a global such as "structuredClone", or a test-kit name such as "mock".'),
};

/** The most bytes of names each api_drift list hands its view (two lists inside the 20,000-byte budget); the text gives the full counts. */
const DRIFT_LIST_BYTES = 8_000;

/** The leading names of a list whose JSON fits in `max` bytes. */
function fitList(xs: string[], max: number): string[] {
  let size = 2;
  let n = 0;
  for (const x of xs) {
    size += JSON.stringify(x).length + 1;
    if (size > max) break;
    n++;
  }
  return xs.slice(0, n);
}

/** Doc comments longer than this are cut in the answer, with a note saying so. */
const DOC_MAX = 4_000;

/** api_lookup: one name from the live types; for a noun, the view lists every method with its doc comment, with drift marked. */
export const apiLookupView = viewSpec<z.infer<z.ZodObject<typeof lookupInput>>, ApiData>({
  name: "api_lookup",
  title: "Look up the live mod API",
  description:
    'Reads a name from the mod types of the Claude Code installed here, so the answer matches this build: a method ("$.audio.play"), a noun ("$.ui"), an event ("tool.call"), a type, exported or not ("McpConnectResult"), a member path ("RenderPropsOf.Pane"), a global of a hooks module ("structuredClone") or a name from \'claude-code/testing\' ("mock"). For a common host global a hooks module lacks ("setTimeout") it says so. Returns the declaration and its doc comment, tagged T1 with the build it came from. For a noun it also lists each method, marking those newer than modsmith\'s knowledge.',
  inputSchema: lookupInput,
  outputSchema: apiDataSchema,
  rowsKey: "methods",
  uiBudgetBytes: 20_000,
  annotations: READ_LOCAL,
  run: async ({ name }, ctx) => {
    const t = await ctx.types();
    const cli = await cliBuildOf(ctx);
    if (!t) throw refusal(noTypes(cli));
    const hit = lookup(t.text, name);
    const build = t.build ?? "unknown build";
    if (!hit) {
      const names = extractNames(t.text);
      const q = name.replace(/^\$\./, "").toLowerCase();
      const noun = names.nouns[q.split(".")[0] ?? ""];
      const near = noun
        ? noun.map((m) => `$.${q.split(".")[0]}.${m}`)
        : [
            ...Object.entries(names.nouns).flatMap(([n, ms]) => [`$.${n}`, ...ms.map((m) => `$.${n}.${m}`)]),
            ...names.events,
            ...names.exports,
          ]
            .filter((x) => x.toLowerCase().includes(q.split(".").pop() ?? q))
            .slice(0, 10);
      near.splice(20);
      throw refusal(`"${name}" is not in the mod types of ${build}.${near.length ? ` Close names: ${near.join(", ")}.` : " Try kb_search."}`);
    }
    const whole = hit.doc.replace(/\n{3,}/g, "\n\n");
    const doc = hit.doc ? clip(whole, DOC_MAX) : "(no doc comment)";
    const docCut = hit.doc !== "" && doc.endsWith("…") && !whole.trimEnd().endsWith("…");
    const lines = [
      `${hit.name} (${hit.kind}) · T1 (engine types) · ${build}`,
      ...buildsDiffer(t.build, cli),
      `From: ${t.path}`,
      ...(hit.module ? [`Import it from "${hit.module}".`] : []),
      ...(hit.kind === "not-global" ? [`${hit.name} is not a global in a hooks module of ${build}. The doc below lists the globals there are.`] : []),
      "",
      "```ts",
      hit.declaration,
      "```",
      ...(hit.note ? [hit.note] : []),
      "",
      doc,
      ...(docCut ? [`(Doc comment cut at ${DOC_MAX.toLocaleString("en-US")} characters.)`] : []),
    ];

    let methods: ApiEntry[] = [];
    let removed: string[] = [];
    if (hit.kind === "noun") {
      const noun = hit.name.replace(/^\$\./, "");
      const live = extractNames(t.text).nouns[noun] ?? [];
      methods = live.map((m) => lookup(t.text, `$.${noun}.${m}`)).filter((x): x is Lookup => x !== null).map((x) => entryOf(ctx.manifest, x, 600));
      removed = (ctx.manifest.nouns[noun] ?? []).filter((m) => !live.includes(m)).map((m) => `$.${noun}.${m}`);
      if (methods.length) {
        lines.push("", "Methods:", ...methods.map((m) => `- ${m.name}${m.drift ? " (new since modsmith's knowledge)" : ""}${m.doc ? `: ${firstSentence(m.doc)}` : ""}`));
      }
      if (removed.length) lines.push("", `In modsmith's knowledge (${ctx.manifest.build ?? "unknown build"}) but not in this build: ${removed.join(", ")}.`);
    }
    return {
      summary: lines.join("\n"),
      data: { kind: "api", query: name, build: t.build, knowledgeBuild: ctx.manifest.build, path: t.path, entry: entryOf(ctx.manifest, hit, DOC_MAX), methods, removed },
    };
  },
});

/** api_drift: what the installed build adds to and removes from modsmith's knowledge; the view highlights both. */
export const apiDriftView = viewSpec<Record<string, never>, DriftData>({
  name: "api_drift",
  title: "Compare the mod API with modsmith's knowledge",
  description:
    "Compares the mod API names of the Claude Code installed here with the build modsmith's knowledge was written against: the $ nouns and methods, events and top-level types (exported or not) added or removed since. Use it to tell whether an answer from kb_search may be out of date.",
  inputSchema: {},
  outputSchema: driftDataSchema,
  uiBudgetBytes: 20_000,
  annotations: READ_LOCAL,
  run: async (_args, ctx) => {
    const t = await ctx.types();
    const cli = await cliBuildOf(ctx);
    if (!t) throw refusal(noTypes(cli));
    const live = extractNames(t.text, t.build);
    const { added, removed } = compareNames(ctx.manifest, live);
    const shownAdded = fitList(added, DRIFT_LIST_BYTES);
    const shownRemoved = fitList(removed, DRIFT_LIST_BYTES);
    const data: DriftData = {
      kind: "drift",
      build: t.build,
      knowledgeBuild: ctx.manifest.build,
      path: t.path,
      added: shownAdded,
      removed: shownRemoved,
      ...(shownAdded.length < added.length ? { addedTotal: added.length } : {}),
      ...(shownRemoved.length < removed.length ? { removedTotal: removed.length } : {}),
    };
    const head = [`modsmith's knowledge: ${ctx.manifest.build ?? "unknown"} · installed: ${t.build ?? "unknown build"} (${t.path})`, ...buildsDiffer(t.build, cli)].join("\n");
    if (added.length === 0 && removed.length === 0) return { summary: `${head}\nNo drift: every $ noun, method, event and top-level type matches.`, data };
    const list = (xs: string[]): string => (xs.length > 60 ? `${xs.slice(0, 60).join(", ")} and ${xs.length - 60} more` : xs.join(", ") || "none");
    return {
      summary: [
        head,
        `Drift: ${added.length} added, ${removed.length} removed.`,
        `Added: ${list(added)}`,
        `Removed: ${list(removed)}`,
        "Concepts that name a removed item may be out of date; check new items with api_lookup.",
      ].join("\n"),
      data,
    };
  },
});

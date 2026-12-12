import { BundleNotFoundError, type Library } from "@helms-ai/okf";
import { conceptPage } from "@helms-ai/okf/kb/answer";
import * as z from "zod/v4";

import { type RatingSource, isLead, ratingText } from "../kb/rating.ts";
import { READ_LOCAL, type Server, type TextResult, answer, clip, fit, refuse } from "./common.ts";

export interface KnowledgeContext {
  /** The knowledge library: opened from files locally, from bundled data on the Worker. */
  kb: { library(): Promise<Library> };
  ratings: RatingSource;
  now: () => Date;
}

const LEAD = "Lead, not fact: check it against the live build before relying on it.";

async function withLibrary(ctx: KnowledgeContext, fn: (lib: Library) => Promise<TextResult>): Promise<TextResult> {
  let lib: Library;
  try {
    lib = await ctx.kb.library();
  } catch (error) {
    if (error instanceof BundleNotFoundError) return refuse(`The knowledge bundle is missing: ${error.message}.`);
    throw error;
  }
  return fn(lib);
}

export function registerKnowledge(server: Server, ctx: KnowledgeContext): void {
  server.registerTool(
    "kb_search",
    {
      title: "Search mod knowledge",
      description:
        "Searches modsmith's knowledge of the Claude Code mod platform: anatomy, events, every $ noun, ui.render components, themes, state, testing, sharing and version history. Each hit shows its source tier (T1 engine types … T5 social posts), stability and the build it was checked on. Read one with kb_read.",
      inputSchema: {
        query: z.string().min(1).max(300).describe('Words to look for, such as "play a sound" or "$.ui.open".'),
        folder: z.string().max(40).optional().describe('Keep one folder: anatomy, events, api, ui, look, state, testing, sharing, versions, sources.'),
        limit: z.number().int().min(1).max(20).optional().describe("How many hits, 1 to 20. Default 8."),
      },
      annotations: READ_LOCAL,
    },
    async ({ query, folder, limit }) =>
      withLibrary(ctx, async (lib) => {
        const want = limit ?? 8;
        const { hits, total } = lib.search(query, { limit: folder ? 200 : want });
        const kept = (folder ? hits.filter((h) => h.concept.id.startsWith(`${folder.replace(/\/$/, "")}/`)) : hits).slice(0, want);
        if (kept.length === 0) return answer(`Nothing in the mod knowledge matches "${query}"${folder ? ` in ${folder}/` : ""}. Try other words, or api_lookup for a name in the live types.`);
        const rows: string[] = [];
        for (const [i, h] of kept.entries()) {
          const r = await ctx.ratings.of(h.concept);
          rows.push(`${i + 1}. ${h.concept.id}: ${h.concept.title}`, `   ${ratingText(r)}${isLead(r) ? ` · ${LEAD}` : ""}`);
          if (h.concept.description) rows.push(`   ${clip(h.concept.description, 200)}`);
        }
        return answer(fit([`${kept.length} of ${folder ? kept.length : total} matches for "${query}":`], rows, 7_000, ["Read one with kb_read(id)."]));
      }),
  );

  server.registerTool(
    "kb_read",
    {
      title: "Read a mod knowledge concept",
      description: "Reads one concept from the mod knowledge by id (from kb_search), with its source tier, stability, sources and the concepts that link to it. Long concepts come in pages: pass from_line to read on.",
      inputSchema: {
        id: z.string().min(1).max(200).describe('A concept id, such as "api/audio" or "ui/pane".'),
        from_line: z.number().int().min(1).optional().describe("The body line to start from, for a long concept."),
      },
      annotations: READ_LOCAL,
    },
    async ({ id, from_line }) =>
      withLibrary(ctx, async (lib) => {
        const c = lib.get(id.replace(/\.md$/, "").replace(/^\//, ""));
        if (!c) {
          const near = lib.suggest(id, 5).map((s) => s.id);
          return refuse(`No concept has the id "${id}".${near.length ? ` Did you mean: ${near.join(", ")}?` : " Find one with kb_search."}`);
        }
        const r = await ctx.ratings.of(c);
        const before = [`Rating: ${ratingText(r)}`, ...(isLead(r) ? [LEAD] : [])];
        return answer(conceptPage(lib, c, { now: ctx.now(), fromLine: from_line, before }).text);
      }),
  );
}

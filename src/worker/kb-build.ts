// Build time only (Node): turns knowledge/ into the Worker's knowledge data.
// build.mjs --worker and test/worker.spec.ts call it.
import { buildSearchIndex, loadBundle, openLibrary } from "@helms-ai/okf";

import { Ratings } from "../server/kb/ratings.ts";
import { KB_DATA_FORMAT, type KbData } from "./kb-data.ts";

export async function buildKbData(root: string): Promise<KbData> {
  const bundle = await loadBundle(root);
  const lib = await openLibrary([{ origin: "shipped", root }]);
  const ratings = new Ratings();
  const table: KbData["ratings"] = {};
  for (const c of lib.concepts) table[c.id] = await ratings.of(c);
  return {
    format: KB_DATA_FORMAT,
    digest: bundle.digest,
    concepts: lib.concepts.map((c) => ({ ...c, root: "" })),
    descriptions: lib.folders.filter((f) => f.description !== null).map((f) => [f.path, f.description!]),
    index: buildSearchIndex(lib.concepts, bundle.digest),
    ratings: table,
  };
}

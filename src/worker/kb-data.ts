// The knowledge bundle as the remote Worker carries it: every concept, the
// folder descriptions, the search index and each concept's rating, in one
// JSON text that build.mjs --worker writes (kb-build.ts). The Worker has no
// files to read, so it opens the library from this instead of from knowledge/.
import { type Concept, Library, SearchEngine, type SearchIndexData } from "@helms-ai/okf";

import type { Rating } from "../server/kb/rating.ts";

export const KB_DATA_FORMAT = "modsmith-worker-kb/1";

export interface KbData {
  format: typeof KB_DATA_FORMAT;
  /** The digest of the knowledge/ bundle it was built from. */
  digest: string;
  /** Each concept with `root` emptied: no build machine path ships. */
  concepts: Concept[];
  /** Folder path → what its index.md says the folder holds. */
  descriptions: [string, string][];
  index: SearchIndexData;
  /** Concept id → its source tier, stability and builds. */
  ratings: Record<string, Rating>;
}

export function parseKbData(text: string): KbData {
  const data = JSON.parse(text) as Partial<KbData>;
  if (data.format !== KB_DATA_FORMAT || !Array.isArray(data.concepts) || !data.index || !data.ratings) {
    throw new Error(`The Worker's knowledge data is not ${KB_DATA_FORMAT}; run node build.mjs --worker.`);
  }
  return data as KbData;
}

export function libraryFromData(data: KbData): Library {
  return new Library(data.concepts, new Map(data.descriptions), new SearchEngine(data.index), { source: "prebuilt", reason: null });
}

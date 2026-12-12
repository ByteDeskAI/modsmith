// Every modsmith concept is rated by its source. The OKF engine keeps only the
// standard frontmatter, so the ratings are read here from each file.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Concept } from "@helms-ai/okf";
import { parse } from "yaml";

import type { Rating, RatingSource } from "./rating.ts";

export { type Rating, type RatingSource, TIER_NAMES, isLead, ratingText } from "./rating.ts";

const str = (v: unknown): string | null => (v === undefined || v === null || v === "" ? null : String(v));

export class Ratings implements RatingSource {
  readonly #cache = new Map<string, Rating>();

  async of(c: Concept): Promise<Rating> {
    const key = `${c.root}\0${c.path}\0${c.digest}`;
    const hit = this.#cache.get(key);
    if (hit) return hit;
    let fm: Record<string, unknown> = {};
    try {
      const text = await readFile(join(c.root, c.path), "utf8");
      const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (m) fm = (parse(m[1]!) as Record<string, unknown> | null) ?? {};
    } catch {
      // A missing file has no rating; kb_check reports the file.
    }
    const r: Rating = { tier: str(fm["source_tier"]), stability: str(fm["stability"]), verifiedOn: str(fm["verified_on"]), since: str(fm["since"]) };
    this.#cache.set(key, r);
    return r;
  }
}

// A concept's rating by its source, and how answers show it. No file access:
// the local server reads ratings from the bundle's files (ratings.ts), the
// remote Worker from a table built at build time.

import type { Concept } from "@helms-ai/okf";

export interface Rating {
  tier: string | null;
  stability: string | null;
  verifiedOn: string | null;
  since: string | null;
}

/** Where the knowledge tools get a concept's rating. */
export interface RatingSource {
  of(c: Concept): Promise<Rating>;
}

export const UNRATED: Rating = { tier: null, stability: null, verifiedOn: null, since: null };

export const TIER_NAMES: Record<string, string> = {
  T1: "engine types and bundled skill",
  T2: "official docs and changelog",
  T3: "official example plugins",
  T4: "community mod source code",
  T5: "blogs, forums, social posts",
};

/** "T1 (engine types and bundled skill) · stable · checked on 2.1.337 · since 2.1.287", or "unrated". */
export function ratingText(r: Rating): string {
  const parts: string[] = [];
  if (r.tier) parts.push(TIER_NAMES[r.tier] ? `${r.tier} (${TIER_NAMES[r.tier]})` : r.tier);
  if (r.stability) parts.push(r.stability);
  if (r.verifiedOn) parts.push(`checked on ${r.verifiedOn}`);
  if (r.since) parts.push(`since ${r.since}`);
  return parts.length ? parts.join(" · ") : "unrated";
}

/** A T4/T5 or fragile fact is a lead to check, not a fact. */
export const isLead = (r: Rating): boolean => r.tier === "T4" || r.tier === "T5" || r.stability === "fragile" || r.stability === "undocumented";

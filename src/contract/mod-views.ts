// The data contract of modsmith's MCP App views: what each view tool puts in
// structuredContent. The server declares these schemas as each tool's
// outputSchema (the kit checks every result against them) and the app reads
// the same shapes as types, so the two cannot drift apart.
//
// Browser-safe: zod only, no Node built-ins. src/server and src/apps both
// import it.
import * as z from "zod/v4";

/** The views' URI prefix: every view is served at ui://mods/<view>/v1. */
export const VIEW_PREFIX = "mods";
export const VIEW_MAJOR = 1;

/**
 * The single-file apps in dist/apps/, and the tools each one draws. One app
 * serves every view: each tool's data names its `kind`, and the app draws the
 * page for it. Nine URIs, one file.
 */
export const APPS = {
  mods: ["search_mods", "browse_new", "get_mod", "compare_mods", "capability_matrix", "extract_technique", "github_login", "api_lookup", "api_drift"],
} as const;
export type AppName = keyof typeof APPS;

/**
 * Each view tool's name, and the view slug its URI uses. The kit requires a
 * view tool's name to start with the prefix, which modsmith's tool names
 * (published before the views) do not; the server registers each view under
 * `mods_<slug>` and then gives the tool its published name back.
 */
export const VIEW_SLUGS = {
  search_mods: "gallery",
  browse_new: "new",
  get_mod: "detail",
  compare_mods: "compare",
  capability_matrix: "matrix",
  extract_technique: "technique",
  github_login: "signin",
  api_lookup: "api",
  api_drift: "drift",
} as const satisfies Record<(typeof APPS)["mods"][number], string>;
export type ViewTool = keyof typeof VIEW_SLUGS;

/** `ui://mods/<slug>/v1` for a view tool. */
export const viewUriOf = (tool: ViewTool): string => `ui://${VIEW_PREFIX}/${VIEW_SLUGS[tool]}/v${VIEW_MAJOR}`;

// ── Mods ────────────────────────────────────────────────────────────────────

export const modCardSchema = z.object({
  slug: z.string(),
  name: z.string(),
  /** The claudemod.com page. */
  url: z.string(),
  stars: z.number().int().nullable(),
  /** "mod/interface" from the feed, or the card's category badge; null when unknown. */
  category: z.string().nullable(),
  /** The card's badges, such as "Official" or "Interface". */
  badges: z.array(z.string()),
  /** The access footprint, such as "Reads Local Data: Draws UI, Reads files". */
  access: z.string().nullable(),
  summary: z.string(),
  author: z.string().nullable(),
  /** ISO date, for the newest entries. */
  published: z.string().nullable(),
});
export type ModCard = z.infer<typeof modCardSchema>;

export const galleryDataSchema = z.object({
  kind: z.literal("gallery"),
  /** search_mods or browse_new. */
  source: z.enum(["search", "new"]),
  /** The heading, as the text answer's first line says it. */
  title: z.string(),
  query: z.string().nullable(),
  category: z.string().nullable(),
  page: z.number().int().positive(),
  hasNext: z.boolean(),
  rows: z.array(modCardSchema),
  /** Why there are no rows, in the text answer's words, or null. */
  notice: z.string().nullable(),
});
export type GalleryData = z.infer<typeof galleryDataSchema>;

/** The names a mod's hooks use, from the capability matrix shipped with modsmith. */
export const modCapabilitiesSchema = z.object({
  /** The commit the names were read at. */
  sha: z.string(),
  methods: z.array(z.string()),
  events: z.array(z.string()),
});
export type ModCapabilities = z.infer<typeof modCapabilitiesSchema>;

export const modDataSchema = z.object({
  kind: z.literal("mod"),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  url: z.string(),
  repository: z.string().nullable(),
  author: z.object({ name: z.string(), url: z.string().nullable() }).nullable(),
  license: z.string().nullable(),
  language: z.string().nullable(),
  category: z.string().nullable(),
  stars: z.number().int().nullable(),
  access: z.array(z.string()),
  scannedCommit: z.string().nullable(),
  scannedCommitUrl: z.string().nullable(),
  installCommands: z.array(z.string()),
  tags: z.array(z.string()),
  /** Null when the mod is not in the capability matrix. */
  capabilities: modCapabilitiesSchema.nullable(),
});
export type ModData = z.infer<typeof modDataSchema>;

export const compareRowSchema = z.object({
  slug: z.string(),
  /** False when claudemod.com had no such entry; `error` says why. */
  found: z.boolean(),
  error: z.string().nullable(),
  name: z.string(),
  url: z.string(),
  stars: z.number().int().nullable(),
  license: z.string().nullable(),
  access: z.array(z.string()),
  category: z.string().nullable(),
  repository: z.string().nullable(),
  language: z.string().nullable(),
});
export type CompareRow = z.infer<typeof compareRowSchema>;

export const compareDataSchema = z.object({
  kind: z.literal("compare"),
  rows: z.array(compareRowSchema),
});
export type CompareData = z.infer<typeof compareDataSchema>;

// ── Capability matrix ───────────────────────────────────────────────────────

export const matrixRowSchema = z.object({
  slug: z.string(),
  repo: z.string(),
  sha: z.string(),
  license: z.string().nullable(),
  /** Indexes into the data's `methods`: the $ methods this mod's hooks use. */
  methods: z.array(z.number().int().nonnegative()),
  /** Indexes into the data's `events`: the events this mod's hooks listen for. */
  events: z.array(z.number().int().nonnegative()),
});
export type MatrixRow = z.infer<typeof matrixRowSchema>;

/** A column: a name, and how many of the rows use it. */
export const matrixColumnSchema = z.object({ name: z.string(), mods: z.number().int().nonnegative() });
export type MatrixColumn = z.infer<typeof matrixColumnSchema>;

export const matrixDataSchema = z.object({
  kind: z.literal("matrix"),
  /** The Claude Code build the names were checked against. */
  build: z.string().nullable(),
  /** The filters asked for. */
  filter: z.object({ noun: z.string().nullable(), event: z.string().nullable(), mod: z.string().nullable() }),
  /** The $ nouns the rows use, most used first. */
  nouns: z.array(matrixColumnSchema),
  /** Every $ method the rows use, by name ("$.clock.every"); rows point into it. */
  methods: z.array(matrixColumnSchema),
  /** Every event the rows listen for, most used first; rows point into it. */
  events: z.array(matrixColumnSchema),
  /** Mods in the matrix before the filter. */
  total: z.number().int().nonnegative(),
  rows: z.array(matrixRowSchema),
  notice: z.string().nullable(),
});
export type MatrixData = z.infer<typeof matrixDataSchema>;

// ── Technique ───────────────────────────────────────────────────────────────

export const techniqueDataSchema = z.object({
  kind: z.literal("technique"),
  repo: z.string(),
  /** The path inside the repository. */
  path: z.string(),
  commit: z.string(),
  /** The file at the commit, with the line range. */
  url: z.string(),
  author: z.string().nullable(),
  license: z.string().nullable(),
  /** "none" when there is no license, "copyleft" for GPL-family code, else null. */
  licenseWarning: z.enum(["none", "copyleft"]).nullable(),
  /** The warning in words, as the text answer says it. */
  warning: z.string().nullable(),
  fromLine: z.number().int().positive(),
  toLine: z.number().int().positive(),
  /** The attribution header, as comment lines; "" for JSON, which has no comments. */
  header: z.string(),
  code: z.string(),
  /** The claudemod.com page, when the mod was named by slug. */
  page: z.string().nullable(),
});
export type TechniqueData = z.infer<typeof techniqueDataSchema>;

// ── GitHub sign-in ──────────────────────────────────────────────────────────

/**
 * One sign-in state. Never a token, never the device code GitHub polls with:
 * only the short code a person types, which is useless without their account.
 */
export const signInDataSchema = z.object({
  kind: z.literal("signin"),
  state: z.enum(["signed-in", "gh", "device", "pending", "slow-down", "done"]),
  /** The text answer, which the view shows as the status line. */
  message: z.string(),
  /** The GitHub login, when known. */
  login: z.string().nullable(),
  /** The command to run, when gh is installed. */
  command: z.string().nullable(),
  /** The code to enter on GitHub, in the device flow. */
  userCode: z.string().nullable(),
  verificationUri: z.string().nullable(),
  expiresInSec: z.number().int().nonnegative().nullable(),
  /** How often the view may check, in seconds. */
  intervalSec: z.number().int().positive().nullable(),
});
export type SignInData = z.infer<typeof signInDataSchema>;

// ── Live API ────────────────────────────────────────────────────────────────

export const apiEntrySchema = z.object({
  name: z.string(),
  /** "member" is a path into a type; "testing" a name of 'claude-code/testing'; "not-global" a host global a hooks module lacks. */
  kind: z.enum(["method", "noun", "event", "type", "member", "global", "testing", "not-global"]),
  declaration: z.string(),
  doc: z.string(),
  /** "added" when the installed build has it and modsmith's knowledge does not. */
  drift: z.enum(["added"]).nullable(),
});
export type ApiEntry = z.infer<typeof apiEntrySchema>;

export const apiDataSchema = z.object({
  kind: z.literal("api"),
  query: z.string(),
  /** The installed build, or null when unknown. */
  build: z.string().nullable(),
  /** The build modsmith's knowledge was written against. */
  knowledgeBuild: z.string().nullable(),
  path: z.string(),
  entry: apiEntrySchema,
  /** For a noun: each method with its doc comment. Empty otherwise. */
  methods: z.array(apiEntrySchema),
  /** For a noun: methods the knowledge has and this build lacks. */
  removed: z.array(z.string()),
});
export type ApiData = z.infer<typeof apiDataSchema>;

export const driftDataSchema = z.object({
  kind: z.literal("drift"),
  build: z.string().nullable(),
  knowledgeBuild: z.string().nullable(),
  path: z.string(),
  added: z.array(z.string()),
  removed: z.array(z.string()),
  /** Set when `added` was cut to fit the view: how many there are in all. */
  addedTotal: z.number().int().nonnegative().optional(),
  /** Set when `removed` was cut to fit the view: how many there are in all. */
  removedTotal: z.number().int().nonnegative().optional(),
});
export type DriftData = z.infer<typeof driftDataSchema>;

export type ViewData = GalleryData | ModData | CompareData | MatrixData | TechniqueData | SignInData | ApiData | DriftData;
export type ViewKind = ViewData["kind"];

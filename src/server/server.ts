import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ViewHtml } from "@helms-ai/mcp-kit/apps";
import { createKnowledgeBase } from "@helms-ai/okf/kb/knowledge-base";

import shippedManifest from "../api/manifest.json" with { type: "json" };
import { type ApiNames, type TypesFile, findTypesFile, loadTypes } from "./api/types.ts";
import { Catalog } from "./catalog/client.ts";
import { SERVER_NAME, createCoreServer } from "./core.ts";
import { type Exec, realExec } from "./exec.ts";
import { GitHubAuth } from "./github/auth.ts";
import type { InjectedSecretProvider } from "./github/spi-secret.ts";
import { GitHub } from "./github/client.ts";
import { Ratings } from "./kb/ratings.ts";
import { type Fetch, Net } from "./net.ts";
import { apiDriftView, apiLookupView } from "./tools/api.ts";
import { githubLoginView, registerAuth } from "./tools/auth.ts";
import { registerDev } from "./tools/dev.ts";
import { type Capabilities, SHIPPED_CAPABILITIES } from "./views/capabilities.ts";
import type { ViewSpec } from "./views/context.ts";
import { REMOTE_VIEW_SPECS } from "./views/register.ts";

declare const __MODSMITH_VERSION__: string;

export { SERVER_NAME };

/** The local server's view tools, in the order tools/list shows them. */
export const VIEW_SPECS: readonly ViewSpec<any, any>[] = [...REMOTE_VIEW_SPECS, githubLoginView, apiLookupView, apiDriftView];

export const INSTRUCTIONS =
  "modsmith: tools for building Claude Code mods (the hooks-module plugins that change Claude Code's own interface and behaviour). Not for MCP Apps. Knowledge: kb_search then kb_read; every answer carries a source tier (T1 engine types … T5 social posts) and a stability, and a T4/T5, fragile or undocumented fact is a lead to check, not a fact. api_lookup reads the mod types of the Claude Code installed here; api_drift says whether the knowledge is behind that build. Community: search_mods, get_mod, browse_new, compare_mods and find_similar read claudemod.com (never its /api/); capability_matrix shows which listed mods use which $ nouns and events; find_capability searches GitHub code for mods using an API. Reuse: mod_source reads a mod's code at a commit; extract_technique copies it under an attribution header with the license, which you keep when pasting. Build: scaffold_mod starts a mod that validates; validate_mod runs claude plugin validate and test. GitHub: github_status, github_login. modsmith never explains how to get around permission prompts, safety hooks, approval checks or the auto-mode classifier.";

export interface ServerOptions {
  knowledgeRoot: string;
  indexFile?: string | undefined;
  env?: Record<string, string | undefined>;
  fetch?: Fetch;
  exec?: Exec;
  /** The live types file; by default found on this machine on each call. */
  types?: () => Promise<TypesFile | null>;
  manifest?: ApiNames;
  now?: () => Date;
  /** Passed to Net; tests set 0 so recorded replies come back at once. */
  minGapMs?: number;
  /** Where a saved sign-in lives off macOS, and which platform rules apply; tests set both. */
  tokenFile?: string;
  platform?: NodeJS.Platform;
  /** The device-flow OAuth App when MODSMITH_GITHUB_CLIENT_ID is unset: undefined is modsmith's own, null turns it off. Tests set null. */
  githubClientId?: string | null;
  /** The MCP App views' single-file HTML; by default dist/apps/mods.html beside dist/server.mjs. Tests pass inline text. */
  viewHtml?: ViewHtml;
  /** The capability matrix; by default src/api/capabilities.json. */
  capabilities?: Capabilities;
  /** Optional Harness SPI home override (tests set a temp directory). */
  spiHome?: string | null;
  /** Optional workspace root for `.harness-spi.json` binding resolution. */
  workspaceRoot?: string | null;
  /** Optional injected `secret-provider@0.1` provider for tests. */
  secretProvider?: InjectedSecretProvider | null;
}

/** The built app beside dist/server.mjs, which build.mjs writes before bundling the server. */
export const appHtml = (): URL => new URL("./apps/mods.html", import.meta.url);

export function createServer(options: ServerOptions): McpServer {
  const env = options.env ?? process.env;
  const exec = options.exec ?? realExec;
  const now = options.now ?? (() => new Date());
  const net = new Net({ ...(options.fetch ? { fetch: options.fetch } : {}), ...(options.minGapMs !== undefined ? { minGapMs: options.minGapMs } : {}), now: () => now().getTime() });
  const auth = new GitHubAuth({
    env,
    exec,
    net,
    ...(options.tokenFile ? { tokenFile: options.tokenFile } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.githubClientId !== undefined ? { defaultClientId: options.githubClientId } : {}),
    ...(options.spiHome !== undefined ? { spiHome: options.spiHome } : {}),
    ...(options.workspaceRoot !== undefined ? { workspaceRoot: options.workspaceRoot } : {}),
    ...(options.secretProvider !== undefined ? { secretProvider: options.secretProvider } : {}),
  });
  const github = new GitHub(net, auth);
  const catalog = new Catalog(net, { now: () => now().getTime() });

  let build: string | null | undefined;
  const claudeBuild = async (): Promise<string | null> => {
    if (build === undefined) {
      const r = await exec("claude", ["--version"], { timeoutMs: 10_000 });
      build = r.code === 0 ? (r.stdout.match(/\d+\.\d+\.\d+/)?.[0] ?? null) : null;
    }
    return build;
  };
  const types = options.types ?? (async () => loadTypes({ env, build: await claudeBuild() }));
  // The build alone, without reading the 1 MB file, unless a test hands the file in.
  const injected = options.types;
  const liveBuild = injected
    ? async (): Promise<string | null> => (await injected())?.build ?? null
    : async (): Promise<string | null> => (await findTypesFile({ env, build: await claudeBuild() }))?.build ?? null;

  return createCoreServer({
    version: typeof __MODSMITH_VERSION__ === "string" ? __MODSMITH_VERSION__ : "dev",
    instructions: INSTRUCTIONS,
    kb: createKnowledgeBase([{ origin: "shipped", root: options.knowledgeRoot, indexFile: options.indexFile }]),
    ratings: new Ratings(),
    catalog,
    github,
    auth,
    manifest: options.manifest ?? (shippedManifest as ApiNames),
    types,
    cliBuild: claudeBuild,
    liveBuild,
    capabilities: options.capabilities ?? SHIPPED_CAPABILITIES,
    now,
    viewHtml: options.viewHtml ?? appHtml(),
    views: VIEW_SPECS,
    codeSearch: true,
    more: (server) => {
      registerDev(server, { exec });
      registerAuth(server, auth);
    },
  });
}

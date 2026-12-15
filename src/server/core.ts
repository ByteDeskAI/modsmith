// The part of the modsmith server that needs no local machine: the knowledge
// tools, the claudemod.com catalog, mod source reads and the views. Both
// servers build on it:
//
//   - server.ts, the local stdio server, adds the tools that run commands, read
//     local files or keep a GitHub token (scaffold_mod, validate_mod,
//     github_status, github_login, find_capability, api_lookup, api_drift);
//   - src/worker/, the remote server for claude.ai, uses it as it is.
//
// Nothing here may import node:fs, node:child_process or the Keychain code,
// even indirectly: the Worker bundles this file. test/worker.spec.ts checks it.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Library } from "@helms-ai/okf";
import type { ViewHtml } from "@helms-ai/mcp-kit/apps";

import type { ApiNames, TypesFile } from "./api/types.ts";
import type { Catalog } from "./catalog/client.ts";
import type { GitHubAuth } from "./github/auth.ts";
import type { GitHub } from "./github/client.ts";
import type { RatingSource } from "./kb/rating.ts";
import { registerCatalog } from "./tools/catalog.ts";
import type { Server } from "./tools/common.ts";
import { registerKnowledge } from "./tools/knowledge.ts";
import { registerSource } from "./tools/source.ts";
import type { Capabilities } from "./views/capabilities.ts";
import type { ViewSpec } from "./views/context.ts";
import { registerViews } from "./views/register.ts";

export const SERVER_NAME = "modsmith";

export interface CoreParts {
  version: string;
  instructions: string;
  kb: { library(): Promise<Library> };
  ratings: RatingSource;
  catalog: Catalog;
  github: GitHub;
  /** GitHub sign-in; null where there is none (the Worker). */
  auth: GitHubAuth | null;
  manifest: ApiNames;
  types: () => Promise<TypesFile | null>;
  /** The `claude` on PATH's version; only the local server has one. */
  cliBuild?: () => Promise<string | null>;
  /** The build of the live types file, for the knowledge tools' staleness note; only the local server has one. */
  liveBuild?: () => Promise<string | null>;
  capabilities: Capabilities;
  now: () => Date;
  viewHtml: ViewHtml;
  /** The view tools to register, in tools/list order. */
  views: readonly ViewSpec<any, any>[];
  /** Register find_capability, which needs a GitHub token. */
  codeSearch: boolean;
  /** More plain tools, registered after the core ones and before the views. */
  more?: (server: Server) => void;
}

export function createCoreServer(parts: CoreParts): McpServer {
  const { catalog, github } = parts;
  const server = new McpServer({ name: SERVER_NAME, version: parts.version }, { instructions: parts.instructions });
  registerKnowledge(server, { kb: parts.kb, ratings: parts.ratings, now: parts.now, ...(parts.liveBuild ? { liveBuild: parts.liveBuild } : {}) });
  registerCatalog(server, { catalog, github }, { codeSearch: parts.codeSearch });
  registerSource(server, { catalog, github });
  parts.more?.(server);
  registerViews(
    server,
    { catalog, github, auth: parts.auth, manifest: parts.manifest, types: parts.types, ...(parts.cliBuild ? { cliBuild: parts.cliBuild } : {}), capabilities: parts.capabilities },
    parts.viewHtml,
    parts.views,
  );
  return server;
}

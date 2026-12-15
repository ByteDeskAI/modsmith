import type { ViewDefinition, ViewHtml } from "@helms-ai/mcp-kit/apps";

import type { ApiNames, TypesFile } from "../api/types.ts";
import type { Catalog } from "../catalog/client.ts";
import type { GitHubAuth } from "../github/auth.ts";
import type { GitHub } from "../github/client.ts";
import type { Capabilities } from "./capabilities.ts";

/** What a view tool's run is handed. */
export interface ModsContext {
  catalog: Catalog;
  github: GitHub;
  /** GitHub sign-in; null on the remote Worker, which has no token and no sign-in. */
  auth: GitHubAuth | null;
  /** The names modsmith's knowledge was written against. */
  manifest: ApiNames;
  /** The live types file, found fresh on each call. */
  types: () => Promise<TypesFile | null>;
  /** The `claude` on PATH's version (`claude --version`); absent where there is no local CLI (the Worker). */
  cliBuild?: () => Promise<string | null>;
  capabilities: Capabilities;
}

/** A view tool before its HTML is known: register.ts adds the one app's HTML to each. */
export type ViewSpec<A, D> = Omit<ViewDefinition<ModsContext, A, D>, "html">;

/** Types a view spec where it is written; register.ts gives it its HTML. */
export const viewSpec = <A, D>(spec: ViewSpec<A, D>): ViewSpec<A, D> => spec;

export type { ViewHtml };

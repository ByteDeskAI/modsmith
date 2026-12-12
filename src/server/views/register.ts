// modsmith's MCP App views, registered through @helms-ai/mcp-kit.
//
// Each view tool is a view spec in its tools/ file: the same text answer as
// before as the summary, the same answer as data for the view, and the kit's
// ui://mods/<view>/v1 resource serving the one single-file app in dist/apps/.
//
// The kit requires every view tool's name to start with the prefix ("mods_").
// modsmith's tool names were published before the views (search_mods,
// get_mod…), and the skill, the instructions and people's prompts use them.
// So each view is prepared under mods_<slug>, which also gives its URI, and
// the registered tool then takes its published name back. Everything else the
// kit does (input validation, the data check against the outputSchema, the
// budgets, the resource, the other invariants) is untouched.
import type { McpServer, RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type AnyView, type RegisteredViews, type ViewHtml, type ViewSet, defineView, prepareViews } from "@helms-ai/mcp-kit/apps";

//
// This file imports no tool that needs the local machine, so the remote Worker
// can register its views through it. The local server adds github_login,
// api_lookup and api_drift to REMOTE_VIEW_SPECS (server.ts).
import { VIEW_PREFIX, VIEW_SLUGS, type ViewTool } from "../../contract/mod-views.ts";
import { CATALOG_VIEWS } from "../tools/catalog.ts";
import { capabilityMatrixView } from "../tools/matrix.ts";
import { extractTechniqueView } from "../tools/source.ts";
import type { ModsContext, ViewSpec } from "./context.ts";

/** The view tools that read only claudemod.com, GitHub and shipped data: the ones the remote Worker serves. */
export const REMOTE_VIEW_SPECS: readonly ViewSpec<any, any>[] = [...CATALOG_VIEWS, capabilityMatrixView, extractTechniqueView];

/** modsmith's plain tools, so the kit's unique-name rule sees them. */
export const OTHER_TOOLS = ["kb_search", "kb_read", "find_similar", "find_capability", "mod_source", "scaffold_mod", "validate_mod", "github_status"] as const;

/** The name a view tool is prepared under: mods_<slug>. */
const kitName = (tool: ViewTool): string => `${VIEW_PREFIX}_${VIEW_SLUGS[tool]}`;

/**
 * The prepared views for one list of specs and one app, kept so that a server
 * built per request (the Worker) prepares them once per isolate, not per call.
 */
const prepared = new WeakMap<readonly ViewSpec<any, any>[], { html: ViewHtml; set: ViewSet<ModsContext> }>();

function viewSet(specs: readonly ViewSpec<any, any>[], html: ViewHtml): ViewSet<ModsContext> {
  const hit = prepared.get(specs);
  if (hit && hit.html === html) return hit.set;
  const defs: AnyView[] = specs.map((spec) => {
    const tool = spec.name as ViewTool;
    if (!(tool in VIEW_SLUGS)) throw new Error(`view tool ${spec.name} has no slug in VIEW_SLUGS`);
    return defineView({ ...spec, name: kitName(tool), html });
  });
  const set = prepareViews<ModsContext>(defs, { prefix: VIEW_PREFIX, reservedNames: [...OTHER_TOOLS, ...specs.map((s) => s.name)], refuseAnimation: true });
  prepared.set(specs, { html, set });
  return set;
}

/** Registers the given view tools and their ui:// resources on one server, serving `html` as the app. */
export function registerViews(server: McpServer, context: ModsContext, html: ViewHtml, specs: readonly ViewSpec<any, any>[]): RegisteredViews {
  const set = viewSet(specs, html);
  // github_login saves a token, so the kit counts it a write and registers it only with writes on.
  const registered = set.register(server, { writesEnabled: true, context });
  const tools = new Map<string, RegisteredTool>();
  for (const spec of specs) {
    const handle = registered.tools.get(kitName(spec.name as ViewTool));
    if (!handle) throw new Error(`the kit did not register ${spec.name}`);
    handle.update({ name: spec.name });
    tools.set(spec.name, handle);
  }
  return { tools, resources: registered.resources };
}

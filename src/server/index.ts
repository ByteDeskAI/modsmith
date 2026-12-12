// Entry point for dist/server.mjs, which .mcp.json starts over stdio. It needs
// no configuration; these environment variables are optional:
//
//   GITHUB_TOKEN / GH_TOKEN      a GitHub token (otherwise gh, then a saved sign-in)
//   MODSMITH_GITHUB_CLIENT_ID    an OAuth App client id with device flow on, for sign-in without gh
//   MODSMITH_TYPES_FILE          a claude-code.d.ts to read instead of finding the live one
import { fileURLToPath } from "node:url";

import { runStdio } from "@helms-ai/mcp-kit/transport";

import { createServer } from "./server.ts";

await runStdio(
  createServer({
    knowledgeRoot: fileURLToPath(new URL("../knowledge/", import.meta.url)),
    indexFile: fileURLToPath(new URL("./kb-index.json", import.meta.url)),
  }),
);

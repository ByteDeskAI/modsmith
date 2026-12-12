#!/usr/bin/env node
// Bundles the server and every dependency into dist/, which is what the plugin
// ships; installers install nothing. dist/ is never committed: CI and the
// marketplace's vendor workflow build it.
//
//   dist/apps/<app>.html the MCP App views, one single file each
//   dist/server.mjs      the stdio MCP server that .mcp.json starts
//   dist/kb-index.json   the search index of knowledge/
//
// With --worker it also writes dist-worker/kb.txt, the knowledge data the
// remote Worker (src/worker/) bundles: concepts, folder descriptions, search
// index and ratings in one JSON text. It lives outside dist/ because dist/ is
// the plugin. wrangler then bundles the Worker from src/worker/index.ts.
//
// The apps are built first, because the server reads them at startup and
// prepareViews fails without them. Each app is measured against
// src/apps/view-budget.json and checked to be one file with a lang and a
// title: the file travels with every resources/read, so its size is a cost on
// every render, and a <script src> left in it points at an origin the host's
// CSP refuses.
import { build } from "esbuild";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { buildIndexFile } from "@helms-ai/okf";
import { build as viteBuild } from "vite";

const root = dirname(fileURLToPath(import.meta.url));
const flag = process.argv.indexOf("--outdir");
const outdir = flag > 0 ? resolve(process.argv[flag + 1]) : join(root, "dist");
const { version } = JSON.parse(readFileSync(join(root, ".claude-plugin/plugin.json"), "utf8"));

// ── The apps ────────────────────────────────────────────────────────────────

const appsSrc = join(root, "src", "apps");
const apps = readdirSync(appsSrc, { withFileTypes: true })
  .filter((d) => d.isDirectory() && readdirSync(join(appsSrc, d.name)).includes("index.html"))
  .map((d) => d.name)
  .sort();
if (apps.length === 0) throw new Error("no app under src/apps has an index.html");
const budget = JSON.parse(readFileSync(join(appsSrc, "view-budget.json"), "utf8"));
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

/** Why a built app may not ship, one line each; [] when it may. */
function appProblems(html) {
  const problems = [];
  const bytes = Buffer.byteLength(html, "utf8");
  const gzip = gzipSync(html, { level: 9 }).length;
  if (bytes > budget.maxBytes) problems.push(`${kb(bytes)}, over the ${kb(budget.maxBytes)} budget`);
  if (gzip > budget.maxGzipBytes) problems.push(`${kb(gzip)} gzipped, over the ${kb(budget.maxGzipBytes)} budget`);
  if (!/^\s*<!doctype html>/i.test(html)) problems.push("does not start with <!doctype html>");
  if (!/<html[^>]*\slang="[^"]+"/i.test(html)) problems.push("the <html> element has no lang");
  if (!/<title>[^<]+<\/title>/i.test(html)) problems.push("has no <title>");
  for (const [what, pattern] of [
    ["a <script src>", /<script\b[^>]*\bsrc\s*=/i],
    ["a <link href> stylesheet", /<link\b[^>]*\brel\s*=\s*["']?stylesheet[^>]*>/i],
    ["a CSS @import of a URL", /@import\s+(?:url\()?["']?https?:/i],
  ]) {
    if (pattern.test(html)) problems.push(`is not one file: it has ${what}`);
  }
  return { problems, bytes, gzip };
}

mkdirSync(join(outdir, "apps"), { recursive: true });
for (const app of apps) {
  const scratch = mkdtempSync(join(tmpdir(), `modsmith-${app}-`));
  try {
    await viteBuild({
      configFile: join(appsSrc, "vite.config.ts"),
      root: appsSrc,
      logLevel: "warn",
      build: { outDir: scratch, emptyOutDir: true, rolldownOptions: { input: join(appsSrc, app, "index.html") } },
    });
    const html = readFileSync(join(scratch, app, "index.html"), "utf8");
    const { problems, bytes, gzip } = appProblems(html);
    if (problems.length) {
      console.error(`dist/apps/${app}.html (${kb(bytes)}, ${kb(gzip)} gzipped):`);
      for (const p of problems) console.error(`- ${p}`);
      process.exit(1);
    }
    cpSync(join(scratch, app, "index.html"), join(outdir, "apps", `${app}.html`));
    console.log(`built apps/${app}.html: ${kb(bytes)} (budget ${kb(budget.maxBytes)}), ${kb(gzip)} gzipped (budget ${kb(budget.maxGzipBytes)}), one file`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// ── The server ──────────────────────────────────────────────────────────────

await build({
  absWorkingDir: root,
  entryPoints: { server: join(root, "src/server/index.ts") },
  outdir,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  legalComments: "none",
  charset: "utf8",
  define: { __MODSMITH_VERSION__: JSON.stringify(version) },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
writeFileSync(join(outdir, "kb-index.json"), await buildIndexFile(join(root, "knowledge")));
console.log(`built ${outdir === join(root, "dist") ? "dist" : outdir}/{apps/*.html,server.mjs,kb-index.json} ${version}`);

// ── The remote Worker's knowledge data ──────────────────────────────────────

if (process.argv.includes("--worker")) {
  const { buildKbData } = await import("./src/worker/kb-build.ts");
  const text = JSON.stringify(await buildKbData(join(root, "knowledge")));
  mkdirSync(join(root, "dist-worker"), { recursive: true });
  writeFileSync(join(root, "dist-worker", "kb.txt"), text);
  console.log(`built dist-worker/kb.txt: ${kb(Buffer.byteLength(text, "utf8"))}, ${kb(gzipSync(text, { level: 9 }).length)} gzipped`);
}

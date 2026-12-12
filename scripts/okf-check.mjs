#!/usr/bin/env node
// Checks the knowledge bundle with @helms-ai/okf, the engine the server's
// kb tools use: node scripts/okf-check.mjs [bundle-dir] [--json]
// Exit 0 with no errors (a stale concept is only a warning), 1 with errors,
// 2 for a usage error or a missing bundle.
import { BundleNotFoundError, checkBundleAt, formatReport } from "@helms-ai/okf";

const args = process.argv.slice(2);
const json = args.includes("--json");
const dir = args.find((a) => a !== "--json") ?? new URL("../knowledge", import.meta.url).pathname;

let report;
try {
  report = await checkBundleAt(dir);
} catch (error) {
  if (!(error instanceof BundleNotFoundError)) throw error;
  console.error(`okf-check: ${error.message}`);
  process.exit(2);
}
console.log(json ? JSON.stringify(report, null, 2) : formatReport(report, { label: dir }));
process.exitCode = report.ok ? 0 : 1;

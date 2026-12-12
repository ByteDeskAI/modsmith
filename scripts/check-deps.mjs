#!/usr/bin/env node
// The clean-deps eval: modsmith installs only from npmjs and the @helms-ai
// scope on GitHub Packages, and nothing anywhere names the old ADAG package scope (OLD_SCOPE below).
//
//   node scripts/check-deps.mjs           static checks (npm test runs these)
//   node scripts/check-deps.mjs --fresh   also clones HEAD to a temp folder and
//                                         runs npm ci and npm run build there
//
// --fresh needs NODE_AUTH_TOKEN for GitHub Packages, as CI has. It is passed
// through the environment and never printed.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Built in parts so this file does not match itself.
const OLD_SCOPE = "@adag" + "-csai";
const NPMJS = "https://registry.npmjs.org/";
const GITHUB_PACKAGES = "https://npm.pkg.github.com/";
const problems = [];

// 1. Every locked package resolves from npmjs, or from GitHub Packages for @helms-ai only.
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
for (const [path, pkg] of Object.entries(lock.packages ?? {})) {
  if (!path || pkg.link) continue;
  const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
  if (!pkg.resolved) {
    problems.push(`package-lock.json: ${name} has no resolved URL`);
  } else if (pkg.resolved.startsWith(GITHUB_PACKAGES)) {
    if (!name.startsWith("@helms-ai/")) problems.push(`package-lock.json: ${name} comes from GitHub Packages but is not @helms-ai`);
  } else if (!pkg.resolved.startsWith(NPMJS)) {
    problems.push(`package-lock.json: ${name} comes from ${new URL(pkg.resolved).origin}`);
  }
}

// 2. .npmrc points only the @helms-ai scope anywhere, and only at GitHub Packages.
for (const line of readFileSync(join(root, ".npmrc"), "utf8").split("\n")) {
  const m = line.trim().match(/^(@[\w-]+:)?registry\s*=\s*(\S+)/);
  if (!m) continue;
  if (m[1] !== "@helms-ai:" || !`${m[2].replace(/\/+$/, "")}/`.startsWith(GITHUB_PACKAGES)) problems.push(`.npmrc: unexpected registry line "${line.trim()}"`);
}

// 3. No mention of the old scope in tracked files, the lockfile, dist/ or the @helms-ai packages installed.
const SKIP_DIRS = /^(node_modules|dist|dist-worker|\.git|\.wrangler|snapshots|community|bin|evals\/results)(\/|$)/;
let tracked;
try {
  tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
} catch {
  // No git checkout (a copied tree): scan the source files instead.
  tracked = readdirSync(root, { withFileTypes: true, recursive: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name).slice(root.length + 1))
    .filter((f) => !SKIP_DIRS.test(f));
}
const scan = (file, label = file) => {
  try {
    if (readFileSync(file, "utf8").includes(OLD_SCOPE)) problems.push(`${label} mentions ${OLD_SCOPE}`);
  } catch {
    // A deleted tracked file or an unreadable one: nothing to scan.
  }
};
for (const f of tracked) scan(join(root, f), f);
const walk = (dir) =>
  existsSync(dir) ? readdirSync(dir, { withFileTypes: true, recursive: true }).filter((d) => d.isFile()).map((d) => join(d.parentPath, d.name)) : [];
for (const f of walk(join(root, "dist"))) scan(f, f.slice(root.length + 1));
for (const f of walk(join(root, "node_modules", "@helms-ai")).filter((f) => /\.(json|js|mjs|cjs|ts)$/.test(f))) scan(f, f.slice(root.length + 1));
if (existsSync(join(root, "node_modules", OLD_SCOPE))) problems.push(`node_modules/${OLD_SCOPE} is installed`);

// 4. Optionally: a fresh clone installs and builds with this configuration alone.
if (process.argv.includes("--fresh")) {
  const dir = mkdtempSync(join(tmpdir(), "modsmith-clean-deps-"));
  try {
    execFileSync("git", ["clone", "--quiet", "--no-hardlinks", root, join(dir, "repo")], { stdio: "inherit" });
    const opts = { cwd: join(dir, "repo"), stdio: "inherit", env: { ...process.env, npm_config_userconfig: join(dir, "empty-npmrc") } };
    execFileSync("npm", ["ci", "--no-audit", "--no-fund"], opts);
    execFileSync("npm", ["run", "build"], opts);
    const fresh = JSON.parse(readFileSync(join(dir, "repo", "node_modules", ".package-lock.json"), "utf8"));
    for (const [path, pkg] of Object.entries(fresh.packages ?? {})) {
      if (pkg.resolved && !pkg.resolved.startsWith(NPMJS) && !(pkg.resolved.startsWith(GITHUB_PACKAGES) && path.includes("node_modules/@helms-ai/"))) {
        problems.push(`fresh clone: ${path} came from ${new URL(pkg.resolved).origin}`);
      }
    }
    console.log("check-deps: a fresh clone installed and built.");
  } catch (error) {
    problems.push(`fresh clone failed: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (problems.length > 0) {
  console.error(`check-deps: ${problems.length} problem(s):\n${problems.map((p) => `- ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`check-deps: ${Object.keys(lock.packages ?? {}).length - 1} locked packages from npmjs or @helms-ai on GitHub Packages; no ${OLD_SCOPE} anywhere.`);

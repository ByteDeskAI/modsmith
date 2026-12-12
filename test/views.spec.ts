// The MCP App views, as a host sees them: each view tool's result carries the
// same text answer as before and structuredContent that matches its
// outputSchema and fits the budgets (the kit's callView checks both), and
// each ui:// resource is a whole HTML document with the minimal CSP.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { callView, readViewResource } from "@helms-ai/mcp-kit/testing";
import type { z } from "zod/v4";

import {
  APPS,
  VIEW_SLUGS,
  type apiDataSchema,
  type compareDataSchema,
  type driftDataSchema,
  type galleryDataSchema,
  type matrixDataSchema,
  type modDataSchema,
  type signInDataSchema,
  type techniqueDataSchema,
  viewUriOf,
} from "../src/contract/mod-views.ts";
import { extractNames } from "../src/server/api/types.ts";
import { fixture, harness } from "./helpers.ts";

type Data<S extends z.ZodType> = z.infer<S>;

/** The wire limit a host draws a view under: the whole result, in characters. */
const WIRE_LIMIT = 32_000;

const site = {
  "https://www.claudemod.com/browse": { body: fixture("claudemod/browse.html") },
  "https://www.claudemod.com/mods/theme-examples": { body: fixture("claudemod/detail-monorepo.html") },
  "https://www.claudemod.com/mods/red-code": { body: fixture("claudemod/detail-repo.html") },
  "https://www.claudemod.com/mods/no-such-mod": { status: 404, body: "not found" },
  "https://www.claudemod.com/rss.xml": { body: fixture("claudemod/rss.xml") },
};

const SHA = "c089d18a459b7dbe7f9bef0b72051eff412c5f80";
const repo = (license: unknown) => ({ body: JSON.stringify({ full_name: "octo/clock-mod", default_branch: "main", stargazers_count: 3, description: null, license }) });
const gh = {
  "https://api.github.com/repos/octo/clock-mod/commits?": { body: JSON.stringify([{ author: { login: "octo" }, commit: { author: { name: "Octo" } } }]) },
  "https://api.github.com/repos/octo/clock-mod/commits/": { body: JSON.stringify({ sha: SHA }) },
  "https://api.github.com/repos/octo/clock-mod": repo({ spdx_id: "MIT" }),
  "https://raw.githubusercontent.com/octo/clock-mod/": { body: "line one\nline two\nline three\n" },
};

const mini = { path: "/fake/claude-code.d.ts", build: "9.9.9", text: fixture("types/mini.d.ts") };
const TOKEN = "ghp_testtokentesttokentesttoken0001";

/** The text a plain call returns, which must equal the view's summary. */
async function sameText(h: Awaited<ReturnType<typeof harness>>, name: string, args: Record<string, unknown>, summary: string): Promise<void> {
  assert.equal((await h.call(name, args)).text, summary);
}

describe("view tools", () => {
  it("lists each view tool under its published name, with its ui://mods URI", async () => {
    const h = await harness();
    const { tools } = await h.client.listTools();
    for (const name of APPS.mods) {
      const tool = tools.find((t) => t.name === name);
      assert.ok(tool, `${name} is listed`);
      assert.deepEqual((tool._meta as { ui?: unknown }).ui, { resourceUri: viewUriOf(name), visibility: ["model", "app"] });
      assert.equal(tool.outputSchema?.type, "object");
    }
    assert.equal(tools.filter((t) => t.name.startsWith("mods_")).length, 0, "no tool keeps the name it was prepared under");
    assert.equal(tools.length, 17);
    for (const t of tools.filter((t) => !(APPS.mods as readonly string[]).includes(t.name))) assert.equal(t._meta?.ui, undefined, `${t.name} has no view`);
  });

  it("serves one HTML document at each URI with the minimal CSP", async () => {
    const h = await harness();
    for (const slug of Object.values(VIEW_SLUGS)) {
      const r = await readViewResource(h.client, `ui://mods/${slug}/v1`);
      assert.match(r.html, /^<!doctype html>/);
    }
  });

  it("search_mods: cards with name, stars, category, access and summary", async () => {
    const h = await harness({ routes: site });
    const v = await callView(h.client, "search_mods", { query: "theme" });
    const d = v.data as Data<typeof galleryDataSchema>;
    assert.equal(d.kind, "gallery");
    assert.equal(d.source, "search");
    assert.equal(d.rows.length, 3);
    assert.deepEqual(
      { slug: d.rows[0]!.slug, stars: d.rows[0]!.stars, category: d.rows[0]!.category, access: d.rows[0]!.access },
      { slug: "theme-examples", stars: 49384, category: "Interface", access: "Reads Local Data: Draws UI, Reads files, Reads env vars" },
    );
    assert.match(v.summary, /^3 results from https:\/\/www\.claudemod\.com\/browse\?q=theme&category=mod/);
    await sameText(h, "search_mods", { query: "theme" }, v.summary);
  });

  it("search_mods: an empty search is an empty gallery with the text's notice", async () => {
    const h = await harness({ routes: { "https://www.claudemod.com/browse": { body: fixture("claudemod/browse-empty.html") } } });
    const v = await callView(h.client, "search_mods", { query: "zzzz" });
    const d = v.data as Data<typeof galleryDataSchema>;
    assert.deepEqual(d.rows, []);
    assert.equal(d.notice, v.summary);
  });

  it("browse_new: the feed as cards with category, author and date", async () => {
    const h = await harness({ routes: site });
    const v = await callView(h.client, "browse_new", { limit: 2 });
    const d = v.data as Data<typeof galleryDataSchema>;
    assert.equal(d.source, "new");
    assert.equal(d.rows.length, 2);
    assert.equal(d.rows[0]!.category, "mod/while-you-wait");
    assert.equal(d.rows[0]!.author, "karanb192");
    assert.match(v.summary, /^2 newest entries:/);
    await sameText(h, "browse_new", { limit: 2 }, v.summary);
  });

  it("get_mod: the entry, its category, and the names its hooks use from the capability matrix", async () => {
    const capabilities = { build: "9.9.9", mods: [{ slug: "theme-examples", repo: "https://github.com/x/y", sha: SHA, license: "MIT", methods: ["$.ui.toast"], events: ["tool.call"] }] };
    const h = await harness({ routes: site, capabilities });
    const v = await callView(h.client, "get_mod", { slug: "theme-examples" });
    const d = v.data as Data<typeof modDataSchema>;
    assert.equal(d.license, "Apache-2.0");
    assert.equal(d.category, "mod/interface");
    assert.equal(d.scannedCommit, "c089d18");
    assert.equal(d.installCommands.length, 2);
    assert.deepEqual(d.capabilities, { sha: SHA, methods: ["$.ui.toast"], events: ["tool.call"] });
    assert.match(v.summary, /Category: mod\/interface/);
    assert.match(v.summary, /Its hooks use \(capability matrix, at c089d18a459b\): \$\.ui\.toast; events: tool\.call\./);
    await sameText(h, "get_mod", { slug: "theme-examples" }, v.summary);
    const other = await callView(h.client, "get_mod", { slug: "red-code" });
    assert.equal((other.data as Data<typeof modDataSchema>).capabilities, null);
  });

  it("compare_mods: side by side, with an unknown slug marked and the rest compared", async () => {
    const h = await harness({ routes: site });
    const v = await callView(h.client, "compare_mods", { slugs: ["theme-examples", "red-code", "no-such-mod"] });
    const d = v.data as Data<typeof compareDataSchema>;
    assert.deepEqual(
      d.rows.map((r) => [r.slug, r.found, r.license, r.stars]),
      [
        ["theme-examples", true, "Apache-2.0", 49384],
        ["red-code", true, null, 0],
        ["no-such-mod", false, null, null],
      ],
    );
    assert.match(v.summary, /Comparing 3 entries/);
    assert.match(v.summary, /License: none \(no reuse rights\)/);
    assert.match(v.summary, /no-such-mod \(no-such-mod\) · not found/);
    await sameText(h, "compare_mods", { slugs: ["theme-examples", "red-code", "no-such-mod"] }, v.summary);
    const bad = await h.call("compare_mods", { slugs: ["red-code", "red-code"] });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /two to four different slugs/);
  });

  it("capability_matrix: the shipped matrix, whole and filtered, within the host's wire limit", async () => {
    const h = await harness();
    const all = await callView(h.client, "capability_matrix", {});
    const d = all.data as Data<typeof matrixDataSchema>;
    assert.ok(d.rows.length >= 10, "the shipped matrix has mods");
    assert.equal(d.rows.length, d.total);
    assert.ok(d.nouns.length > 0 && d.events.length > 0);
    assert.ok(JSON.stringify(all.result).length < WIRE_LIMIT, `the whole result is ${JSON.stringify(all.result).length} characters`);
    const ui = await callView(h.client, "capability_matrix", { noun: "$.ui" });
    const u = ui.data as Data<typeof matrixDataSchema>;
    assert.ok(u.rows.length > 0 && u.rows.length < d.total);
    for (const r of u.rows) assert.ok(r.methods.some((i) => u.methods[i]!.name.startsWith("$.ui.")), `${r.slug} uses $.ui`);
    assert.match(ui.summary, /community mods that use \$\.ui/);
    await sameText(h, "capability_matrix", { noun: "$.ui" }, ui.summary);
    const none = await callView(h.client, "capability_matrix", { event: "no.such.event" });
    assert.deepEqual((none.data as Data<typeof matrixDataSchema>).rows, []);
  });

  it("extract_technique: the code, its header, source and license, with the warnings", async () => {
    const h = await harness({ routes: gh });
    const v = await callView(h.client, "extract_technique", { mod: "octo/clock-mod", file: "hooks/register.ts", start_line: 2, end_line: 3 }, { modelBudgetBytes: 40_000 });
    const d = v.data as Data<typeof techniqueDataSchema>;
    assert.equal(d.code, "line two\nline three");
    assert.equal(d.license, "MIT");
    assert.equal(d.licenseWarning, null);
    assert.equal(d.url, `https://github.com/octo/clock-mod/blob/${SHA}/hooks/register.ts#L2-L3`);
    assert.match(d.header, /^\/\/ Copied from /);
    assert.ok(v.summary.includes(d.header) && v.summary.includes(d.code));
    await sameText(h, "extract_technique", { mod: "octo/clock-mod", file: "hooks/register.ts", start_line: 2, end_line: 3 }, v.summary);

    const none = await harness({ routes: { ...gh, "https://api.github.com/repos/octo/clock-mod": repo(null) } });
    const n = (await callView(none.client, "extract_technique", { mod: "octo/clock-mod", file: "hooks/register.ts" }, { modelBudgetBytes: 40_000 })).data as Data<typeof techniqueDataSchema>;
    assert.equal(n.licenseWarning, "none");
    assert.match(n.warning ?? "", /no license/);

    const gpl = await harness({ routes: { ...gh, "https://api.github.com/repos/octo/clock-mod": repo({ spdx_id: "GPL-3.0" }) } });
    const g = (await callView(gpl.client, "extract_technique", { mod: "octo/clock-mod", file: "hooks/register.ts" }, { modelBudgetBytes: 40_000 })).data as Data<typeof techniqueDataSchema>;
    assert.equal(g.licenseWarning, "copyleft");
  });

  it("extract_technique keeps a long excerpt's whole text answer", async () => {
    const long = Array.from({ length: 900 }, (_, i) => `const line${i} = "${"x".repeat(12)}";`).join("\n");
    const h = await harness({ routes: { ...gh, "https://raw.githubusercontent.com/octo/clock-mod/": { body: long } } });
    const r = await h.call("extract_technique", { mod: "octo/clock-mod", file: "hooks/register.ts" });
    assert.ok(r.text.length > 20_000);
    assert.ok(r.text.includes("const line899"));
  });

  it("github_login: the gh command as data", async () => {
    const h = await harness({ exec: { "gh --version": { stdout: "gh version 2.80.0" } } });
    const v = await callView(h.client, "github_login", {});
    const d = v.data as Data<typeof signInDataSchema>;
    assert.equal(d.state, "gh");
    assert.equal(d.command, "gh auth login --web --hostname github.com");
  });

  it("github_login: the device code and URL, never the device code GitHub polls with, never the token", async () => {
    let polls = 0;
    const h = await harness({
      env: { MODSMITH_GITHUB_CLIENT_ID: "Iv1.test" },
      routes: {
        "https://github.com/login/device/code": { body: JSON.stringify({ device_code: "secret-device-code-xyz", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 }) },
        "https://github.com/login/oauth/access_token": () => ({ body: JSON.stringify(++polls === 1 ? { error: "authorization_pending" } : { access_token: TOKEN }) }),
        "https://api.github.com/user": { body: JSON.stringify({ login: "octo" }) },
      },
    });
    const start = await callView(h.client, "github_login", {});
    const s = start.data as Data<typeof signInDataSchema>;
    assert.deepEqual([s.state, s.userCode, s.verificationUri, s.expiresInSec, s.intervalSec], ["device", "ABCD-1234", "https://github.com/login/device", 900, 5]);
    const wait = await callView(h.client, "github_login", { check: true });
    assert.equal((wait.data as Data<typeof signInDataSchema>).state, "pending");
    const done = await callView(h.client, "github_login", { check: true });
    const d = done.data as Data<typeof signInDataSchema>;
    assert.equal(d.state, "done");
    assert.equal(d.login, "octo");
    for (const r of [start, wait, done]) {
      const wire = JSON.stringify(r.result);
      assert.ok(!wire.includes("secret-device-code-xyz"), "no device code");
      assert.ok(!wire.includes(TOKEN), "no token");
    }
  });

  it("api_lookup: a noun's methods with their doc comments, tagged with the build, drift marked", async () => {
    const manifest = extractNames(mini.text.replace("toast: (text: string) => void;", "notify: (text: string) => void;"), "9.9.8");
    const h = await harness({ types: mini, manifest });
    const v = await callView(h.client, "api_lookup", { name: "$.ui" });
    const d = v.data as Data<typeof apiDataSchema>;
    assert.equal(d.entry.kind, "noun");
    assert.equal(d.build, "9.9.9");
    assert.equal(d.knowledgeBuild, "9.9.8");
    assert.deepEqual(
      d.methods.map((m) => [m.name, m.drift]),
      [
        ["$.ui.status", null],
        ["$.ui.toast", "added"],
      ],
    );
    assert.deepEqual(d.removed, ["$.ui.notify"]);
    assert.match(v.summary, /\$\.ui \(noun\) · T1 \(engine types\) · 9\.9\.9/);
    assert.match(v.summary, /- \$\.ui\.toast \(new since modsmith's knowledge\)/);
    const m = await callView(h.client, "api_lookup", { name: "$.audio.play" });
    const md = m.data as Data<typeof apiDataSchema>;
    assert.equal(md.entry.doc, "Plays a clip once.");
    assert.deepEqual(md.methods, []);
  });

  it("api_drift: what the installed build added and removed", async () => {
    const edited = mini.text.replace("toast: (text: string) => void;", "notify: (text: string) => void;");
    const h = await harness({ types: { ...mini, build: "9.9.10", text: edited }, manifest: extractNames(mini.text, "9.9.9") });
    const v = await callView(h.client, "api_drift", {});
    const d = v.data as Data<typeof driftDataSchema>;
    assert.deepEqual(d.added, ["$.ui.notify"]);
    assert.deepEqual(d.removed, ["$.ui.toast"]);
    assert.match(v.summary, /Drift: 1 added, 1 removed\./);
  });
});

describe("the capability matrix data", () => {
  it("holds names only: slug, repo, commit, license and the $ methods and events", () => {
    const c = JSON.parse(readFileSync(new URL("../src/api/capabilities.json", import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(c).sort(), ["build", "mods"]);
    const manifest = JSON.parse(readFileSync(new URL("../src/api/manifest.json", import.meta.url), "utf8"));
    assert.equal(c.build, manifest.build);
    assert.ok(c.mods.length > 0);
    for (const m of c.mods) {
      assert.deepEqual(Object.keys(m).sort(), ["events", "license", "methods", "repo", "sha", "slug"]);
      assert.match(m.slug, /^[a-z0-9][a-z0-9._-]*$/);
      assert.match(m.repo, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\/[\w./-]+)?$/);
      assert.match(m.sha, /^[0-9a-f]{40}$/);
      for (const name of m.methods) {
        assert.match(name, /^\$\.[a-z]\w*\.[A-Za-z_$][\w$]*$/);
        assert.ok(manifest.nouns[name.split(".")[1]], `${name} is a $ noun of the manifest`);
      }
      for (const e of m.events) assert.ok(manifest.events.includes(e), `${e} is a manifest event`);
    }
  });
});

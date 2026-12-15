import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { ApiNames, TypesFile } from "../src/server/api/types.ts";
import type { Exec, ExecResult } from "../src/server/exec.ts";
import type { Fetch } from "../src/server/net.ts";
import type { InjectedSecretProvider } from "../src/server/github/spi-secret.ts";
import { createServer } from "../src/server/server.ts";
import type { Capabilities } from "../src/server/views/capabilities.ts";

export const fixture = (p: string): string => readFileSync(fileURLToPath(new URL(`./fixtures/${p}`, import.meta.url)), "utf8");
export const KNOWLEDGE = fileURLToPath(new URL("../knowledge/", import.meta.url));

export type Reply = { status?: number; body: string; headers?: Record<string, string> };
export type Route = Reply | ((url: string, init?: RequestInit) => Reply);

/** A fetch that answers from a table of URL prefixes, and records every URL. Unknown URLs fail the test loudly. */
export function fakeFetch(routes: Record<string, Route>): { fetch: Fetch; urls: string[] } {
  const urls: string[] = [];
  const fetch: Fetch = async (url, init) => {
    urls.push(url);
    const key = Object.keys(routes)
      .filter((k) => url.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`unexpected request in test: ${url}`);
    const r = routes[key]!;
    const { status, body, headers } = typeof r === "function" ? r(url, init) : r;
    return new Response(status && status >= 300 && status < 400 ? null : body, { status: status ?? 200, headers: headers ?? {} });
  };
  return { fetch, urls };
}

/** An exec that answers from a table keyed by "cmd arg1 arg2", falling back to "not found". */
export function fakeExec(table: Record<string, Partial<ExecResult>>): { exec: Exec; calls: string[] } {
  const calls: string[] = [];
  const exec: Exec = async (cmd, args) => {
    const line = [cmd, ...args].join(" ");
    calls.push(line);
    const key = Object.keys(table)
      .filter((k) => line.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) return { code: 127, stdout: "", stderr: `${cmd}: not found` };
    return { code: 0, stdout: "", stderr: "", ...table[key] };
  };
  return { exec, calls };
}

/** A stand-in for dist/apps/mods.html, so the server tests need no build. */
export const TEST_VIEW_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>modsmith test view</title></head><body><div id="root"></div></body></html>';

export interface Harness {
  call: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError: boolean }>;
  /** The whole result: structuredContent, _meta and all. */
  raw: (name: string, args?: Record<string, unknown>) => Promise<CallToolResult>;
  client: Client;
  server: McpServer;
  urls: string[];
  execCalls: string[];
}

export async function harness(
  options: {
    routes?: Record<string, Route>;
    exec?: Record<string, Partial<ExecResult>>;
    env?: Record<string, string>;
    types?: TypesFile | null;
    /** Find the types file as the real server does (from env), instead of injecting `types`. */
    liveTypes?: boolean;
    manifest?: ApiNames;
    capabilities?: Capabilities;
    spiHome?: string | null;
    secretProvider?: InjectedSecretProvider | null;
  } = {},
): Promise<Harness> {
  const { fetch, urls } = fakeFetch(options.routes ?? {});
  const { exec, calls } = fakeExec(options.exec ?? {});
  const server = createServer({
    knowledgeRoot: KNOWLEDGE,
    env: options.env ?? {},
    fetch,
    exec,
    ...(options.liveTypes ? {} : { types: async () => options.types ?? null }),
    now: () => new Date("2026-12-08T12:00:00Z"),
    minGapMs: 0,
    // Never the real home folder: a saved sign-in and SPI config go to fresh temp paths.
    tokenFile: join(mkdtempSync(join(tmpdir(), "modsmith-test-")), "github-token"),
    spiHome: options.spiHome ?? join(mkdtempSync(join(tmpdir(), "modsmith-spi-")), "harness-spi"),
    platform: "linux",
    // No built-in OAuth App: tests that want the device flow set MODSMITH_GITHUB_CLIENT_ID.
    githubClientId: null,
    viewHtml: { text: TEST_VIEW_HTML },
    ...(options.secretProvider !== undefined ? { secretProvider: options.secretProvider } : {}),
    ...(options.manifest ? { manifest: options.manifest } : {}),
    ...(options.capabilities ? { capabilities: options.capabilities } : {}),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return {
    urls,
    execCalls: calls,
    client,
    server,
    raw: async (name, args = {}) => (await client.callTool({ name, arguments: args })) as CallToolResult,
    call: async (name, args = {}) => {
      const r = (await client.callTool({ name, arguments: args })) as { content: { type: string; text: string }[]; isError?: boolean };
      return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError === true };
    },
  };
}

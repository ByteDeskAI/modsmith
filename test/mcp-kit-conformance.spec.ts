import assert from "node:assert/strict";
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST_SERVER = join(REPO_ROOT, "dist", "server.mjs");
const OPSPEC_PATH = join(REPO_ROOT, "operations.spec.json");
const MCP_JSON_PATH = join(REPO_ROOT, ".mcp.json");
const PLUGIN_JSON_PATH = join(REPO_ROOT, ".claude-plugin", "plugin.json");

interface JsonRpcRequest {
  readonly jsonrpc: "2.0";
  readonly id?: number;
  readonly method: string;
  readonly params?: object;
}

interface JsonRpcError {
  readonly code: number;
  readonly message: string;
}

interface JsonRpcResponse<TResult> {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly result?: TResult;
  readonly error?: JsonRpcError;
}

interface InitializeResult {
  readonly protocolVersion: string;
  readonly serverInfo: {
    readonly name: string;
    readonly version: string;
  };
  readonly capabilities: {
    readonly tools?: object;
  };
}

interface ToolAnnotations {
  readonly readOnlyHint?: boolean;
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly openWorldHint?: boolean;
}

interface LiveTool {
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly inputSchema: object;
  readonly outputSchema?: object;
  readonly annotations?: ToolAnnotations;
}

interface ToolsListResult {
  readonly tools: readonly LiveTool[];
}

interface ToolCallTextBlock {
  readonly type: string;
  readonly text?: string;
}

interface ToolsCallResult {
  readonly content: readonly ToolCallTextBlock[];
  readonly structuredContent?: {
    readonly kind?: string;
    readonly rows?: readonly unknown[];
    readonly nouns?: readonly unknown[];
  };
  readonly isError?: boolean;
}

interface OperationSpecCli {
  readonly path: readonly string[];
  readonly summary?: string;
}

interface OperationSpecMcp {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly readOnlyDescription?: string;
}

interface OperationSpecPolicy {
  readonly access: "read" | "write" | "destructive";
  readonly audit?: boolean;
  readonly idempotent?: boolean;
}

interface OperationSpecCompaction {
  readonly returnsRecord?: boolean;
  readonly maxBytes?: number;
}

interface OperationSpecEntry {
  readonly id: string;
  readonly cli: OperationSpecCli;
  readonly mcp: OperationSpecMcp;
  readonly policy: OperationSpecPolicy;
  readonly inputSchema: object;
  readonly outputSchema: object;
  readonly compaction?: OperationSpecCompaction;
}

interface OperationSpecV1 {
  readonly specVersion: string;
  readonly service: {
    readonly name: string;
    readonly toolPrefix: string;
    readonly version: string;
    readonly description?: string;
  };
  readonly operations: readonly OperationSpecEntry[];
}

interface McpServerLauncherConfig {
  readonly command: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

interface McpJsonConfig {
  readonly mcpServers: Readonly<Record<string, McpServerLauncherConfig>>;
}

interface PluginManifest {
  readonly name: string;
  readonly version: string;
}

interface PendingRpc {
  readonly resolve: (value: JsonRpcResponse<unknown>) => void;
  readonly reject: (reason: Error) => void;
  readonly timer: NodeJS.Timeout;
}

class StdioMcpClient {
  readonly #proc: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<number, PendingRpc>();
  #buffer = "";
  #nextId = 1;
  #stderr = "";

  constructor(command: string, args: readonly string[], env?: NodeJS.ProcessEnv) {
    this.#proc = spawn(command, [...args], {
      cwd: REPO_ROOT,
      env: env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.#proc.stdout.setEncoding("utf8");
    this.#proc.stderr.setEncoding("utf8");
    this.#proc.stderr.on("data", (chunk: string) => {
      this.#stderr += chunk;
    });
    this.#proc.stdout.on("data", (chunk: string) => {
      this.#buffer += chunk;
      const lines = this.#buffer.split("\n");
      this.#buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parsed = JSON.parse(trimmed) as JsonRpcResponse<unknown>;
        if (typeof parsed.id === "number") {
          const entry = this.#pending.get(parsed.id);
          if (entry) {
            clearTimeout(entry.timer);
            this.#pending.delete(parsed.id);
            entry.resolve(parsed);
          }
        }
      }
    });
    this.#proc.on("exit", (code, signal) => {
      for (const [id, entry] of this.#pending) {
        clearTimeout(entry.timer);
        this.#pending.delete(id);
        entry.reject(
          new Error(`MCP process exited early (code=${String(code)}, signal=${String(signal)}): ${this.#stderr}`),
        );
      }
    });
  }

  request<TResult>(method: string, params: object = {}, timeoutMs = 15_000): Promise<TResult> {
    const id = this.#nextId++;
    const payload: JsonRpcRequest = { jsonrpc: "2.0", id, method, params };
    return new Promise<TResult>((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        rejectPromise(new Error(`RPC timeout for ${method} after ${String(timeoutMs)}ms. stderr: ${this.#stderr}`));
      }, timeoutMs);
      this.#pending.set(id, {
        timer,
        resolve: (msg) => {
          if (msg.error) {
            rejectPromise(new Error(`RPC ${method} error ${String(msg.error.code)}: ${msg.error.message}`));
          } else {
            resolvePromise(msg.result as TResult);
          }
        },
        reject: rejectPromise,
      });
      this.#proc.stdin.write(`${JSON.stringify(payload)}\n`);
    });
  }

  notify(method: string, params?: object): void {
    const payload: JsonRpcRequest = params ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", method };
    this.#proc.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  async initialize(): Promise<InitializeResult> {
    const result = await this.request<InitializeResult>("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "modsmith-tck", version: "1.0.0" },
    });
    this.notify("notifications/initialized");
    return result;
  }

  async close(): Promise<void> {
    for (const [id, entry] of this.#pending) {
      clearTimeout(entry.timer);
      this.#pending.delete(id);
    }
    if (this.#proc.exitCode === null && !this.#proc.killed) {
      this.#proc.stdin.end();
      this.#proc.kill("SIGTERM");
      await new Promise<void>((resolveClose) => {
        const timer = setTimeout(() => {
          if (this.#proc.exitCode === null) this.#proc.kill("SIGKILL");
          resolveClose();
        }, 2_000);
        this.#proc.once("exit", () => {
          clearTimeout(timer);
          resolveClose();
        });
      });
    }
  }
}

function assertAllowedKeys(obj: object, allowed: readonly string[], label: string): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    assert.ok(allowedSet.has(key), `${label} has unexpected property "${key}"`);
  }
}

function validateOperationSpecV1(spec: OperationSpecV1): void {
  assertAllowedKeys(spec, ["specVersion", "service", "operations"], "root");
  assert.equal(spec.specVersion, "1.0.0");

  assertAllowedKeys(spec.service, ["name", "toolPrefix", "version", "description"], "service");
  assert.match(spec.service.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.match(spec.service.toolPrefix, /^[a-z][a-z0-9_]*$/);
  assert.ok(spec.service.version.length >= 1, "service.version must be non-empty");

  assert.ok(Array.isArray(spec.operations) && spec.operations.length >= 1, "operations must be non-empty");

  const ids = new Set<string>();
  const mcpNames = new Set<string>();
  const cliPaths = new Set<string>();

  for (const op of spec.operations) {
    assertAllowedKeys(op, ["id", "cli", "mcp", "policy", "inputSchema", "outputSchema", "compaction"], `op(${op.id})`);
    assert.match(op.id, /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_-]*)*$/, `invalid id: ${op.id}`);
    assert.ok(!ids.has(op.id), `duplicate operation id: ${op.id}`);
    ids.add(op.id);

    assertAllowedKeys(op.cli, ["path", "summary"], `op(${op.id}).cli`);
    assert.ok(Array.isArray(op.cli.path) && op.cli.path.length >= 1, `op(${op.id}).cli.path must be non-empty`);
    for (const seg of op.cli.path) {
      assert.match(seg, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `invalid cli.path segment "${seg}" in ${op.id}`);
    }
    const pathKey = op.cli.path.join(" ");
    assert.ok(!cliPaths.has(pathKey), `duplicate cli.path: ${pathKey}`);
    cliPaths.add(pathKey);

    assertAllowedKeys(op.mcp, ["name", "title", "description", "readOnlyDescription"], `op(${op.id}).mcp`);
    assert.match(op.mcp.name, /^[a-z][a-z0-9_]*$/, `invalid mcp.name: ${op.mcp.name}`);
    assert.ok(!mcpNames.has(op.mcp.name), `duplicate mcp.name: ${op.mcp.name}`);
    mcpNames.add(op.mcp.name);
    assert.ok(op.mcp.title.length >= 1, `op(${op.id}).mcp.title must be non-empty`);
    assert.ok(op.mcp.description.length >= 1, `op(${op.id}).mcp.description must be non-empty`);

    assertAllowedKeys(op.policy, ["access", "audit", "idempotent"], `op(${op.id}).policy`);
    assert.ok(
      op.policy.access === "read" || op.policy.access === "write" || op.policy.access === "destructive",
      `invalid policy.access in ${op.id}`,
    );

    assert.equal(typeof op.inputSchema, "object");
    assert.ok(op.inputSchema !== null && !Array.isArray(op.inputSchema));
    assert.equal(typeof op.outputSchema, "object");
    assert.ok(op.outputSchema !== null && !Array.isArray(op.outputSchema));

    if (op.compaction !== undefined) {
      assertAllowedKeys(op.compaction, ["returnsRecord", "maxBytes"], `op(${op.id}).compaction`);
      if (op.compaction.maxBytes !== undefined) {
        assert.ok(Number.isInteger(op.compaction.maxBytes) && op.compaction.maxBytes >= 256);
      }
    }
  }
}

function expandPluginRoot(value: string, pluginRoot: string): string {
  return value.replaceAll("${CLAUDE_PLUGIN_ROOT}", pluginRoot);
}

describe("mcp-kit OperationSpec v1 & 5-layer conformance gate", () => {
  const plugin = JSON.parse(readFileSync(PLUGIN_JSON_PATH, "utf8")) as PluginManifest;
  const spec = JSON.parse(readFileSync(OPSPEC_PATH, "utf8")) as OperationSpecV1;

  it("Layer 3: live black-box stdio JSON-RPC TCK against built dist/server.mjs", async () => {
    assert.ok(existsSync(DIST_SERVER), `dist/server.mjs must exist (run npm run build first): ${DIST_SERVER}`);

    const client = new StdioMcpClient(process.execPath, [DIST_SERVER]);
    try {
      const init = await client.initialize();
      assert.equal(init.serverInfo.name, plugin.name);
      assert.equal(init.serverInfo.version, plugin.version);
      assert.ok(init.protocolVersion.length > 0);
      assert.ok(init.capabilities.tools !== undefined);

      const listed = await client.request<ToolsListResult>("tools/list");
      assert.equal(listed.tools.length, spec.operations.length);

      // Live read-only tools/call: kb_search
      const searchRes = await client.request<ToolsCallResult>("tools/call", {
        name: "kb_search",
        arguments: { query: "audio", limit: 3 },
      });
      assert.notEqual(searchRes.isError, true);
      const searchText = searchRes.content.map((b) => b.text ?? "").join("\n");
      assert.ok(searchText.length > 0, "kb_search returned empty text");
      assert.match(searchText, /T[1-5]/, "kb_search response should include source tier rating");

      // Live read-only tools/call: kb_read
      const readRes = await client.request<ToolsCallResult>("tools/call", {
        name: "kb_read",
        arguments: { id: "api/audio" },
      });
      assert.notEqual(readRes.isError, true);
      const readText = readRes.content.map((b) => b.text ?? "").join("\n");
      assert.ok(readText.length > 0, "kb_read returned empty text");

      // Live read-only MCP App view tools/call: capability_matrix
      const matrixRes = await client.request<ToolsCallResult>("tools/call", {
        name: "capability_matrix",
        arguments: {},
      });
      assert.notEqual(matrixRes.isError, true);
      assert.equal(matrixRes.structuredContent?.kind, "matrix");
      assert.ok(Array.isArray(matrixRes.structuredContent?.rows) && matrixRes.structuredContent.rows.length > 0);
      assert.ok(Array.isArray(matrixRes.structuredContent?.nouns) && matrixRes.structuredContent.nouns.length > 0);
    } finally {
      await client.close();
    }
  });

  it("Layer 4: OperationSpec v1 schema validity & golden tool-schema parity", async () => {
    validateOperationSpecV1(spec);
    assert.equal(spec.service.name, plugin.name);
    assert.equal(spec.service.version, plugin.version);

    const client = new StdioMcpClient(process.execPath, [DIST_SERVER]);
    try {
      await client.initialize();
      const { tools } = await client.request<ToolsListResult>("tools/list");

      const liveByName = new Map(tools.map((t) => [t.name, t]));
      const specByName = new Map(spec.operations.map((op) => [op.mcp.name, op]));

      assert.deepEqual(
        [...liveByName.keys()].sort(),
        [...specByName.keys()].sort(),
        "live tools/list names must match operations.spec.json 1-to-1",
      );

      for (const [name, live] of liveByName) {
        const declared = specByName.get(name);
        assert.ok(declared, `missing operation spec for ${name}`);

        assert.equal(live.title, declared.mcp.title, `title drift for ${name}`);
        assert.equal(live.description, declared.mcp.description, `description drift for ${name}`);
        assert.deepEqual(live.inputSchema, declared.inputSchema, `inputSchema drift for ${name}`);

        if (live.outputSchema !== undefined) {
          assert.deepEqual(live.outputSchema, declared.outputSchema, `outputSchema drift for ${name}`);
        }

        const ann = live.annotations ?? {};
        if (declared.policy.access === "read") {
          assert.equal(ann.readOnlyHint, true, `${name}: expected readOnlyHint=true`);
          assert.equal(ann.destructiveHint, false, `${name}: expected destructiveHint=false`);
        } else if (declared.policy.access === "write") {
          assert.equal(ann.readOnlyHint, false, `${name}: expected readOnlyHint=false`);
          assert.equal(ann.destructiveHint, false, `${name}: expected destructiveHint=false`);
        } else {
          assert.equal(ann.destructiveHint, true, `${name}: expected destructiveHint=true`);
        }
        assert.equal(
          Boolean(ann.idempotentHint),
          Boolean(declared.policy.idempotent),
          `${name}: idempotentHint drift`,
        );
      }
    } finally {
      await client.close();
    }
  });

  it("Layer 5: real .mcp.json launcher smoke test", async () => {
    const mcpConfig = JSON.parse(readFileSync(MCP_JSON_PATH, "utf8")) as McpJsonConfig;
    const launcher = mcpConfig.mcpServers["modsmith"];
    assert.ok(launcher, ".mcp.json must declare mcpServers.modsmith");

    const command = expandPluginRoot(launcher.command, REPO_ROOT);
    const args = (launcher.args ?? []).map((arg) => expandPluginRoot(arg, REPO_ROOT));
    const extraEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(launcher.env ?? {})) {
      extraEnv[k] = expandPluginRoot(v, REPO_ROOT);
    }

    assert.ok(
      args.some((a) => existsSync(a)),
      `.mcp.json expanded args must point to an existing built entrypoint: ${args.join(" ")}`,
    );

    const client = new StdioMcpClient(command, args, { ...process.env, ...extraEnv });
    try {
      const init = await client.initialize();
      assert.equal(init.serverInfo.name, plugin.name);
      assert.equal(init.serverInfo.version, plugin.version);

      const listed = await client.request<ToolsListResult>("tools/list");
      assert.equal(listed.tools.length, spec.operations.length);
    } finally {
      await client.close();
    }
  });
});

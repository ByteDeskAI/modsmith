// Optional Harness SPI v0.2 `secret-provider@0.1` consumer for modsmith's GitHub token.
// Resolves GITHUB_TOKEN / GH_TOKEN in memory via 6-tier DI precedence, and returns a
// typed miss when zero providers exist or a provider has no GitHub token so callers
// fall back cleanly to `gh auth token` and modsmith's saved sign-in.
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import * as z from "zod/v4";

import type { Exec } from "../exec.ts";

export const SECRET_PROVIDER_CONTRACT = "secret-provider@0.1" as const;
export const SECRET_PROVIDER_BIND_ENV = "HARNESS_SPI_BIND_SECRET_PROVIDER_V0_1" as const;
export const GITHUB_SECRET_NAMES: readonly string[] = ["GITHUB_TOKEN", "GH_TOKEN"];
const DEFAULT_TIMEOUT_MS = 10_000;

export type SecretProviderBindingTier = "injected" | "env" | "workspace" | "user-binding" | "auto-priority" | "none";

export interface SecretResolveEnvParams {
  readonly names: readonly string[];
  readonly namespace: string | null;
  readonly repoRoot: string | null;
}

export interface SecretResolveEnvResult {
  readonly env: Readonly<Record<string, string>>;
  readonly resolvedNames: readonly string[];
  readonly missingNames?: readonly string[] | undefined;
  readonly backend: string;
}

export interface InjectedSecretProvider {
  readonly id: string;
  readonly resolveEnv: (params: SecretResolveEnvParams) => Promise<SecretResolveEnvResult | null>;
}

export interface SecretProviderLookupOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly exec: Exec;
  readonly workspaceRoot?: string | null | undefined;
  readonly spiHome?: string | null | undefined;
  readonly injectedProvider?: InjectedSecretProvider | null | undefined;
}

export type SecretProviderLookupResult =
  | {
      readonly ok: true;
      readonly token: string;
      readonly providerId: string;
      readonly tier: SecretProviderBindingTier;
    }
  | {
      readonly ok: false;
      readonly providerId: string | null;
      readonly tier: SecretProviderBindingTier;
      readonly reason: string;
    };

interface ExecTransportConfig {
  readonly command: string;
  readonly args?: readonly string[] | undefined;
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly timeoutMs?: number | undefined;
}

interface ProviderDescriptor {
  readonly id: string;
  readonly contract?: string | undefined;
  readonly contractVersion?: string | undefined;
  readonly enabled?: boolean | undefined;
  readonly priority?: number | undefined;
  readonly features?: readonly string[] | undefined;
  readonly transport?: string | undefined;
  readonly exec?: ExecTransportConfig | undefined;
  readonly transports?: { readonly exec?: ExecTransportConfig | undefined } | undefined;
}

interface BindingDirective {
  readonly provider?: string | undefined;
  readonly preferred?: readonly string[] | undefined;
  readonly disabled?: readonly string[] | undefined;
}

interface ResolvedBindingPlan {
  readonly tier: SecretProviderBindingTier;
  readonly descriptor: ProviderDescriptor | null;
  readonly reason: string;
}

const execConfigSchema = z.object({
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  timeoutMs: z.number().finite().positive().optional(),
});

const descriptorSchema = z.object({
  id: z.string().min(1),
  contract: z.string().optional(),
  contractVersion: z.string().optional(),
  enabled: z.boolean().optional(),
  priority: z.number().finite().optional(),
  features: z.array(z.string()).optional(),
  transport: z.string().optional(),
  exec: execConfigSchema.optional(),
  transports: z.object({ exec: execConfigSchema.optional() }).optional(),
});

const bindingEntrySchema = z.object({
  provider: z.string().optional(),
  preferred: z.array(z.string()).optional(),
  disabled: z.array(z.string()).optional(),
});

const workspaceBindingsSchema = z.object({
  bindings: z.record(z.string(), bindingEntrySchema).optional(),
});

const userBindingsSchema = z.object({
  contracts: z.record(z.string(), bindingEntrySchema).optional(),
});

const wireResponseSchema = z.object({
  ok: z.boolean(),
  result: z
    .object({
      env: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
  error: z
    .object({
      code: z.string().optional(),
      message: z.string().optional(),
    })
    .optional(),
});

export function resolveSpiHome(env: Readonly<Record<string, string | undefined>>, explicitSpiHome?: string | null): string {
  if (explicitSpiHome && explicitSpiHome.trim()) {
    return resolve(explicitSpiHome.trim());
  }
  const spiEnv = env["HARNESS_SPI_HOME"]?.trim();
  if (spiEnv) return resolve(spiEnv);
  const xdg = env["XDG_CONFIG_HOME"]?.trim();
  if (xdg) return join(resolve(xdg), "harness-spi");
  if (process.platform === "win32" && env["LOCALAPPDATA"]?.trim()) {
    return join(resolve(env["LOCALAPPDATA"].trim()), "harness-spi");
  }
  const home = resolve(env["HOME"]?.trim() || env["USERPROFILE"]?.trim() || homedir());
  return join(home, ".config", "harness-spi");
}

function readJsonWithSchema<T>(filePath: string, schema: z.ZodType<T>): T | null {
  try {
    const raw = readFileSync(filePath, "utf8");
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function checkDescriptorSecurity(filePath: string, transport: string | undefined): boolean {
  if (process.platform === "win32") return true;
  if (transport && !["exec", "ipc", "hybrid"].includes(transport)) return true;
  try {
    const st = lstatSync(filePath);
    if (st.isSymbolicLink()) return false;
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) return false;
    if ((st.mode & 0o022) !== 0) return false;
    return true;
  } catch {
    return false;
  }
}

function getExecConfig(descriptor: ProviderDescriptor): ExecTransportConfig | null {
  return descriptor.exec ?? descriptor.transports?.exec ?? null;
}

function listSecretProviders(spiHome: string): ProviderDescriptor[] {
  const dir = join(spiHome, "contracts", SECRET_PROVIDER_CONTRACT, "providers");
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return [];
  }

  const out: ProviderDescriptor[] = [];
  for (const name of files) {
    if (!name.endsWith(".json")) continue;
    const file = join(dir, name);
    const desc = readJsonWithSchema(file, descriptorSchema);
    if (!desc) continue;
    if (desc.enabled === false) continue;
    if (desc.contract && desc.contract !== SECRET_PROVIDER_CONTRACT) continue;
    if (!checkDescriptorSecurity(file, desc.transport)) continue;
    if (desc.features && desc.features.length > 0 && !desc.features.includes("resolve-env")) continue;
    if (!getExecConfig(desc)) continue;
    out.push(desc);
  }

  out.sort((a, b) => {
    const pa = a.priority ?? 100;
    const pb = b.priority ?? 100;
    if (pb !== pa) return pb - pa;
    return a.id.localeCompare(b.id);
  });
  return out;
}

function resolveBindingPlan(
  env: Readonly<Record<string, string | undefined>>,
  spiHome: string,
  workspaceRoot: string | null,
): ResolvedBindingPlan {
  const envBind = env[SECRET_PROVIDER_BIND_ENV]?.trim() ?? "";
  if (envBind === "disabled" || envBind === "builtin") {
    return { tier: "env", descriptor: null, reason: `disabled by ${SECRET_PROVIDER_BIND_ENV}=${envBind}` };
  }

  const candidates = listSecretProviders(spiHome);
  if (candidates.length === 0) {
    return { tier: "none", descriptor: null, reason: "no secret-provider@0.1 providers installed" };
  }

  if (envBind) {
    const hit = candidates.find((c) => c.id === envBind) ?? null;
    return {
      tier: "env",
      descriptor: hit,
      reason: hit ? "matched env binding" : `bound provider "${envBind}" not found`,
    };
  }

  const wsBinding: BindingDirective | undefined = workspaceRoot
    ? readJsonWithSchema(join(resolve(workspaceRoot), ".harness-spi.json"), workspaceBindingsSchema)?.bindings?.[SECRET_PROVIDER_CONTRACT]
    : undefined;
  const disabledSet = new Set<string>(wsBinding?.disabled ?? []);

  if (wsBinding?.provider) {
    if (wsBinding.provider === "disabled" || wsBinding.provider === "builtin") {
      return { tier: "workspace", descriptor: null, reason: `disabled by workspace binding (${wsBinding.provider})` };
    }
    const hit = candidates.find((c) => c.id === wsBinding.provider && !disabledSet.has(c.id)) ?? null;
    if (hit) return { tier: "workspace", descriptor: hit, reason: "matched workspace binding" };
  }
  if (wsBinding?.preferred) {
    for (const prefId of wsBinding.preferred) {
      if (disabledSet.has(prefId)) continue;
      const hit = candidates.find((c) => c.id === prefId);
      if (hit) return { tier: "workspace", descriptor: hit, reason: "matched workspace preferred list" };
    }
  }

  const userBinding = readJsonWithSchema(join(spiHome, "bindings.json"), userBindingsSchema)?.contracts?.[SECRET_PROVIDER_CONTRACT];
  for (const d of userBinding?.disabled ?? []) disabledSet.add(d);

  if (userBinding?.provider) {
    if (userBinding.provider === "disabled" || userBinding.provider === "builtin") {
      return { tier: "user-binding", descriptor: null, reason: `disabled by user binding (${userBinding.provider})` };
    }
    const hit = candidates.find((c) => c.id === userBinding.provider && !disabledSet.has(c.id)) ?? null;
    if (hit) return { tier: "user-binding", descriptor: hit, reason: "matched user binding" };
  }

  const eligible = candidates.find((c) => !disabledSet.has(c.id)) ?? null;
  if (!eligible) {
    return { tier: "none", descriptor: null, reason: "all secret-provider@0.1 providers disabled" };
  }
  return { tier: "auto-priority", descriptor: eligible, reason: "selected highest-priority provider" };
}

function pickGitHubToken(envMap: Readonly<Record<string, string>> | undefined): string | null {
  if (!envMap) return null;
  for (const name of GITHUB_SECRET_NAMES) {
    const val = envMap[name]?.trim();
    if (val) return val;
  }
  return null;
}

/**
 * Queries an optional `secret-provider@0.1` SPI provider for `GITHUB_TOKEN` / `GH_TOKEN`.
 * Returns `{ ok: false }` cleanly when zero providers are configured or no token is returned.
 */
export async function lookupGitHubTokenViaSpi(options: SecretProviderLookupOptions): Promise<SecretProviderLookupResult> {
  const workspaceRoot = options.workspaceRoot ?? null;

  if (options.injectedProvider) {
    try {
      const res = await options.injectedProvider.resolveEnv({
        names: GITHUB_SECRET_NAMES,
        namespace: null,
        repoRoot: workspaceRoot,
      });
      const token = pickGitHubToken(res?.env);
      if (token) {
        return { ok: true, token, providerId: options.injectedProvider.id, tier: "injected" };
      }
      return { ok: false, providerId: options.injectedProvider.id, tier: "injected", reason: "injected provider returned no GitHub token" };
    } catch (err) {
      return {
        ok: false,
        providerId: options.injectedProvider.id,
        tier: "injected",
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  const spiHome = resolveSpiHome(options.env, options.spiHome);
  const plan = resolveBindingPlan(options.env, spiHome, workspaceRoot);
  if (!plan.descriptor) {
    return { ok: false, providerId: null, tier: plan.tier, reason: plan.reason };
  }

  const descriptor = plan.descriptor;
  const execCfg = getExecConfig(descriptor);
  if (!execCfg) {
    return { ok: false, providerId: descriptor.id, tier: plan.tier, reason: "provider missing exec transport" };
  }

  const timeoutMs = Math.max(100, execCfg.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const wireRequest = {
    spi: "0.2",
    id: `req_${Date.now()}`,
    contract: SECRET_PROVIDER_CONTRACT,
    contractVersion: descriptor.contractVersion ?? "0.1.0",
    op: "resolve-env",
    params: {
      names: GITHUB_SECRET_NAMES,
      namespace: null,
      repoRoot: workspaceRoot,
    },
    context: {
      workspace: workspaceRoot,
      caller: "Helms-AI/modsmith",
      deadlineMs: timeoutMs,
    },
  };

  const childEnv: Record<string, string | undefined> = {
    ...options.env,
    ...(execCfg.env ?? {}),
    HARNESS_SPI_VERSION: "0.2",
  };
  const out = await options.exec(execCfg.command, execCfg.args ?? [], {
    timeoutMs,
    input: `${JSON.stringify(wireRequest)}\n`,
    env: childEnv,
  });

  if (out.code !== 0) {
    return { ok: false, providerId: descriptor.id, tier: plan.tier, reason: `provider exited ${out.code}` };
  }

  const lines = out.stdout
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const lastLine = lines[lines.length - 1];
  if (!lastLine) {
    return { ok: false, providerId: descriptor.id, tier: plan.tier, reason: "provider produced empty stdout" };
  }

  try {
    const parsed = wireResponseSchema.safeParse(JSON.parse(lastLine));
    if (!parsed.success || !parsed.data.ok) {
      return {
        ok: false,
        providerId: descriptor.id,
        tier: plan.tier,
        reason: parsed.success ? (parsed.data.error?.message ?? "provider returned ok: false") : "invalid SPI wire response",
      };
    }
    const token = pickGitHubToken(parsed.data.result?.env);
    if (!token) {
      return { ok: false, providerId: descriptor.id, tier: plan.tier, reason: "GitHub token not present in provider" };
    }
    return { ok: true, token, providerId: descriptor.id, tier: plan.tier };
  } catch {
    return { ok: false, providerId: descriptor.id, tier: plan.tier, reason: "provider emitted invalid JSON" };
  }
}

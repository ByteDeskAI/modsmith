// The one door to the network. Every request the server makes goes through
// Net.get, which enforces:
//
//   - an allowlist of hosts: claudemod.com, api.github.com, raw.githubusercontent.com,
//     github.com (device-flow sign-in only);
//   - claudemod.com's robots.txt: never /api/, /auth/ or /admin;
//   - a generic user agent, a timeout, a per-host minimum gap between requests,
//     and a cache with an expiry time;
//   - no token in any error text.
//
// fetch is injected, so tests replay recorded responses and never touch the network.

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const USER_AGENT = "Mozilla/5.0 (compatible; modsmith/0.1; +https://github.com/Helms-AI/modsmith)";

export const ALLOWED_HOSTS = ["www.claudemod.com", "api.github.com", "raw.githubusercontent.com", "github.com"] as const;

const MAX_REDIRECTS = 3;

/** Paths on claudemod.com that robots.txt disallows. Refused before any request. */
export const CLAUDEMOD_DISALLOWED = ["/api/", "/auth/", "/admin"] as const;

export class NetError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "NetError";
    this.status = status;
  }
}

export interface NetOptions {
  fetch?: Fetch;
  /** How long a cached response stays fresh, in ms. Default 10 minutes. */
  ttlMs?: number;
  /** Minimum gap between two requests to one host, in ms. Default 250. */
  minGapMs?: number;
  timeoutMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface GetOptions {
  headers?: Record<string, string>;
  /** Skip the cache for this request. */
  fresh?: boolean;
  method?: "GET" | "POST";
  body?: string;
  /** Statuses answered as a normal response instead of a NetError. */
  okStatuses?: readonly number[];
}

export interface NetResponse {
  status: number;
  url: string;
  text: string;
  headers: Record<string, string>;
}

/** Removes anything that looks like a token from text that may be shown or logged. */
export function redact(text: string): string {
  return text
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[token]")
    .replace(/(authorization:\s*)(bearer|token)\s+\S+/gi, "$1$2 [token]");
}

/** Where a URL may go, or why not. claudemod.com answers from www.claudemod.com, so the bare host is folded into it. */
export function checkUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new NetError(`Not a URL: ${raw}`);
  }
  if (url.protocol !== "https:") throw new NetError(`Only https is allowed: ${url.origin}`);
  if (url.hostname === "claudemod.com") url.hostname = "www.claudemod.com";
  if (!(ALLOWED_HOSTS as readonly string[]).includes(url.hostname)) {
    throw new NetError(`modsmith does not contact ${url.hostname}. Allowed hosts: ${ALLOWED_HOSTS.join(", ")}.`);
  }
  if (url.hostname === "www.claudemod.com") {
    const path = url.pathname.toLowerCase();
    for (const banned of CLAUDEMOD_DISALLOWED) {
      if (path === banned.replace(/\/$/, "") || path.startsWith(banned)) {
        throw new NetError(`claudemod.com's robots.txt disallows ${banned}; modsmith never requests it.`);
      }
    }
  }
  return url;
}

export class Net {
  readonly #fetch: Fetch;
  readonly #ttl: number;
  readonly #gap: number;
  readonly #timeout: number;
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #cache = new Map<string, { at: number; res: NetResponse }>();
  readonly #last = new Map<string, number>();
  /** Every URL requested, in order. Tests read it to prove what was and was not asked for. */
  readonly log: string[] = [];

  constructor(options: NetOptions = {}) {
    this.#fetch = options.fetch ?? ((url, init) => fetch(url, init));
    this.#ttl = options.ttlMs ?? 10 * 60_000;
    this.#gap = options.minGapMs ?? 250;
    this.#timeout = options.timeoutMs ?? 15_000;
    this.#now = options.now ?? Date.now;
    this.#sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async get(raw: string, options: GetOptions = {}): Promise<NetResponse> {
    const url = checkUrl(raw);
    const method = options.method ?? "GET";
    const key = `${method} ${url.href} ${options.body ?? ""} ${options.headers?.["Authorization"] ? "auth" : "anon"}`;
    const hit = this.#cache.get(key);
    if (method === "GET" && !options.fresh && hit && this.#now() - hit.at < this.#ttl) return hit.res;

    const wait = (this.#last.get(url.hostname) ?? -Infinity) + this.#gap - this.#now();
    if (wait > 0) await this.#sleep(wait);
    this.#last.set(url.hostname, this.#now());

    // Redirects are followed by hand, so every hop passes checkUrl: a redirect
    // can never reach another host or a path robots.txt disallows.
    let res: Response;
    let target = url;
    for (let hop = 0; ; hop++) {
      this.log.push(`${method} ${target.href}`);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.#timeout);
      try {
        const init: RequestInit = {
          method,
          headers: { "User-Agent": USER_AGENT, ...options.headers },
          signal: controller.signal,
          redirect: "manual",
        };
        if (options.body !== undefined) init.body = options.body;
        res = await this.#fetch(target.href, init);
      } catch (error) {
        const why = error instanceof Error && error.name === "AbortError" ? `timed out after ${this.#timeout} ms` : String(error);
        throw new NetError(redact(`Could not reach ${target.hostname}: ${why}`));
      } finally {
        clearTimeout(timer);
      }
      const location = res.headers.get("location");
      if (res.status < 300 || res.status >= 400 || !location) break;
      if (hop >= MAX_REDIRECTS) throw new NetError(`${target.hostname} redirected more than ${MAX_REDIRECTS} times.`);
      target = checkUrl(new URL(location, target).href);
    }
    const text = await res.text();
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      headers[k] = v;
    });
    const out: NetResponse = { status: res.status, url: target.href, text, headers };
    if (!res.ok && !(options.okStatuses ?? []).includes(res.status)) {
      throw new NetError(redact(`${target.hostname} answered ${res.status} for ${target.pathname}`), res.status);
    }
    if (method === "GET" && res.ok) this.#cache.set(key, { at: this.#now(), res: out });
    return out;
  }
}

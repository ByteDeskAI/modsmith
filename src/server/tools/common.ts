import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpKitError } from "@helms-ai/mcp-kit";

import { NeedsTokenError } from "../github/client.ts";
import { NetError, redact } from "../net.ts";
import { LayoutChangedError } from "../catalog/parse.ts";

export interface TextResult {
  [key: string]: unknown;
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

export const answer = (text: string): TextResult => ({ content: [{ type: "text", text }] });

/** A clean error the model can act on. Never a thrown exception, never a token. */
export const refuse = (text: string): TextResult => ({ isError: true, content: [{ type: "text", text: redact(text) }] });

/** Reads only; reaches the network. */
export const READ_REMOTE = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;
/** Reads only; stays on this machine. */
export const READ_LOCAL = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** Turns the errors a tool expects into refusals; anything else is a bug and propagates. */
export async function guarded(fn: () => Promise<TextResult>): Promise<TextResult> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof NeedsTokenError || error instanceof NetError || error instanceof LayoutChangedError) return refuse(error.message);
    throw error;
  }
}

/**
 * A refusal from a view tool's run, to throw: the kit answers it as an
 * isError text result with exactly this text, as refuse() does for a plain tool.
 */
export const refusal = (text: string): McpKitError => new McpKitError(redact(text));

/** guarded() for a view tool's run: the errors a tool expects become refusals; anything else is a bug. */
export async function viewGuarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof NeedsTokenError || error instanceof NetError || error instanceof LayoutChangedError) throw refusal(error.message);
    throw error;
  }
}

export type Server = McpServer;

/** Shortens free text to max characters on a word boundary. */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${sp > max * 0.6 ? cut.slice(0, sp) : cut}…`;
}

/** Keeps a text answer under a size budget, saying how many rows were dropped. */
export function fit(head: string[], rows: string[], budget = 7_000, tail: string[] = []): string {
  const out = [...head];
  let size = out.join("\n").length + tail.join("\n").length;
  let shown = 0;
  for (const row of rows) {
    if (size + row.length + 1 > budget) break;
    out.push(row);
    size += row.length + 1;
    shown++;
  }
  if (shown < rows.length) out.push(`(${rows.length - shown} more not shown; narrow the request.)`);
  return [...out, ...tail].join("\n");
}

// The modsmith app against the kit's fake host: every kind of data the view
// tools answer, the loading and failed states, and each control's message to
// the host.
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { type ConnectedView, connectView } from "@helms-ai/mcp-kit/view";
import { ViewProvider } from "@helms-ai/mcp-kit/view/react";
import { type FakeHost, checkPendingSkeleton, linkedFakeHost } from "@helms-ai/mcp-kit/testing/host";
import { act } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { API, COMPARE, DRIFT, EMPTY_GALLERY, FAILED, GALLERY, HANDLERS, MATRIX, MOD, SIGNIN_DEVICE, SIGNIN_DONE, SIGNIN_GH, TECHNIQUE, TOOLS, resultOf, signInChecks } from "../dev/fixtures.ts";
import { VIEW } from "../view.config.ts";
import { ModsApp } from "./ModsApp.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { root: Root; view: ConnectedView; el: HTMLElement }[] = [];
afterEach(async () => {
  for (const { root, view, el } of mounted.splice(0)) {
    act(() => root.unmount());
    el.remove();
    await view.close();
  }
  signInChecks.queue = [];
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
}

async function mount(result?: CallToolResult): Promise<{ host: FakeHost; el: HTMLElement }> {
  const { host, viewTransport } = linkedFakeHost({ tools: TOOLS, handlers: HANDLERS });
  const view = connectView({ ...VIEW, transport: viewTransport, autoResize: false });
  await Promise.all([view.ready, host.initialized]);
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  mounted.push({ root, view, el });
  await act(async () => {
    root.render(
      <ViewProvider view={view}>
        <ModsApp />
      </ViewProvider>,
    );
  });
  if (result) {
    await act(() => host.sendToolResult(result));
    await settle();
  }
  return { host, el };
}

const buttons = (el: HTMLElement): HTMLButtonElement[] => [...el.querySelectorAll("button")];
const button = (el: HTMLElement, text: string | RegExp): HTMLButtonElement | undefined =>
  buttons(el).find((b) => {
    const name = b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "";
    const shown = b.textContent?.trim() ?? "";
    return typeof text === "string" ? name === text || shown === text : text.test(name) || text.test(shown);
  });
const click = async (b: HTMLButtonElement | undefined): Promise<void> => {
  if (!b) throw new Error("no such button");
  await act(async () => b.click());
  await settle();
};

describe("ModsApp", () => {
  it("draws a static skeleton while the tool runs, then the gallery cards", async () => {
    const { host, el } = await mount();
    const held = await host.holdResult({ query: "theme" });
    expect(checkPendingSkeleton(el, "search_mods")).toEqual({ ok: true, violations: [] });
    await act(() => held.release(resultOf(GALLERY)));
    await settle();
    const cards = el.querySelectorAll('[data-testid="mod-card"]');
    expect(cards).toHaveLength(2);
    expect(el.textContent).toContain("Theme Examples");
    expect(el.textContent).toContain("★ 49,384");
    expect(el.textContent).toContain("Access: Reads Local Data: Draws UI, Reads files");
    expect(el.querySelector("form")).toBeNull();
    expect(buttons(el).every((b) => b.type === "button")).toBe(true);
  });

  it("opens a mod from its card through get_mod, and Back returns to the gallery", async () => {
    const { host, el } = await mount(resultOf(GALLERY));
    await click(button(el, "Open Red Code"));
    expect(host.calls.at(-1)).toEqual({ name: "get_mod", arguments: { slug: "red-code" } });
    expect(el.querySelector("h2")?.textContent).toBe("red-code");
    await click(button(el, "Back"));
    expect(el.querySelectorAll('[data-testid="mod-card"]')).toHaveLength(2);
  });

  it("compares the picked mods through compare_mods", async () => {
    const { host, el } = await mount(resultOf(GALLERY));
    await click(button(el, "Pick Theme Examples to compare"));
    expect(button(el, /^Compare 2/)).toBeUndefined();
    await click(button(el, "Pick Red Code to compare"));
    await click(button(el, "Compare 2"));
    expect(host.calls.at(-1)).toEqual({ name: "compare_mods", arguments: { slugs: ["theme-examples", "red-code"] } });
    expect(el.textContent).toContain("Compare 3 mods");
    expect(el.textContent).toContain("None: no reuse rights");
    expect(el.textContent).toContain("Not found: claudemod.com answered 404");
  });

  it("searches claudemod.com from the search field on Enter", async () => {
    const { host, el } = await mount(resultOf(MOD));
    const input = el.querySelector<HTMLInputElement>('input[aria-label="Search mods"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "sound");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    await settle();
    expect(host.calls.at(-1)).toEqual({ name: "search_mods", arguments: { query: "sound" } });
  });

  it("draws an empty gallery and a failure in the tool's own words", async () => {
    const { el } = await mount(resultOf(EMPTY_GALLERY));
    expect(el.textContent).toContain("claudemod.com has no mod entries matching that search.");
    const failed = await mount(FAILED);
    expect(failed.el.textContent).toContain('claudemod.com has no entry "nope".');
  });

  it("shows a mod in full: no-license warning, install commands, and the names its hooks use", async () => {
    const { host, el } = await mount(resultOf(MOD));
    expect(el.textContent).toContain("No license");
    expect(el.textContent).toContain("Mod / Interface");
    expect(el.textContent).toContain("claude plugin install red-code@red-code-mods");
    await click(button(el, "$.ui.toast"));
    expect(host.calls.at(-1)).toEqual({ name: "api_lookup", arguments: { name: "$.ui.toast" } });
    await click(button(el, "Back"));
    await click(button(el, "Read the code"));
    expect(host.calls.at(-1)).toEqual({ name: "mod_source", arguments: { mod: "red-code" } });
    expect(el.textContent).toContain("hooks/register.ts (40 B)");
    await click(button(el, "Back"));
    await click(button(el, "https://github.com/lejoey50-coder/red-code"));
    expect(host.links).toContain("https://github.com/lejoey50-coder/red-code");
  });

  it("draws the matrix: a cell opens the mod's code, a heading searches GitHub and shows its refusal", async () => {
    const { host, el } = await mount(resultOf(MATRIX));
    expect(el.querySelectorAll('[data-testid="matrix-row"]')).toHaveLength(2);
    expect(el.textContent).toContain("2 of 42 community mods");
    expect(el.textContent).toContain("GPL-3.0");
    await click(button(el, /^fm uses \$\.clock: every, now/));
    expect(host.calls.at(-1)).toEqual({ name: "mod_source", arguments: { mod: "fm" } });
    await click(button(el, "Back"));
    await click(button(el, /^Search GitHub for \$\.ui/));
    expect(host.calls.at(-1)).toEqual({ name: "find_capability", arguments: { pattern: "$.ui." } });
    expect(el.textContent).toContain("needs a GitHub token");
    await click(button(el, "Back"));
    await click(button(el, "Mods that listen for tool.call"));
    expect(host.calls.at(-1)).toEqual({ name: "capability_matrix", arguments: { event: "tool.call" } });
  });

  it("shows copied code with its header, the license warning, and copies both", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { el } = await mount(resultOf(TECHNIQUE));
    expect(el.textContent).toContain("No license");
    expect(el.textContent).toContain("// Copied from https://github.com/octo/clock-mod");
    await click(button(el, "Copy the code with its attribution header"));
    expect(writeText).toHaveBeenCalledWith(`${TECHNIQUE.header}\n${TECHNIQUE.code}`);
    expect(el.textContent).toContain("The code and its attribution header is copied.");
  });

  it("says to select the text when the host refuses the clipboard", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) }, configurable: true });
    const { el } = await mount(resultOf(TECHNIQUE));
    await click(button(el, "Copy the code with its attribution header"));
    expect(el.textContent).toContain("Select the text and copy it yourself.");
  });

  it("shows the device code and URL, checks with github_login(check: true), and stops when signed in", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => {}) }, configurable: true });
    const { host, el } = await mount(resultOf(SIGNIN_DEVICE));
    expect(el.textContent).toContain("ABCD-1234");
    await click(button(el, "Open https://github.com/login/device"));
    expect(host.links).toContain("https://github.com/login/device");
    await click(button(el, "Check now"));
    expect(host.calls.at(-1)).toEqual({ name: "github_login", arguments: { check: true } });
    expect(el.textContent).toContain("Waiting for you to enter the code on GitHub.");
    signInChecks.queue = [resultOf(SIGNIN_DONE)];
    await click(button(el, "Check now"));
    expect(el.textContent).toContain("Signed in to GitHub as @octo");
    expect(button(el, "Check now")).toBeUndefined();
  });

  it("stops checking on a refusal and offers to start again with a fresh card", async () => {
    const { host, el } = await mount(resultOf(SIGNIN_DEVICE));
    signInChecks.queue = [{ isError: true, content: [{ type: "text", text: "The code expired. Call github_login again for a new one." }] }];
    await click(button(el, "Check now"));
    expect(el.textContent).toContain("The code expired.");
    await click(button(el, "Start again"));
    expect(host.calls.at(-1)).toEqual({ name: "github_login", arguments: {} });
    expect(el.textContent).not.toContain("Sign-in stopped");
    expect(el.textContent).toContain("ABCD-1234");
    expect(button(el, "Check now")).toBeDefined();
    // A second failure and restart, now that the card sits on the stack: still a fresh card.
    signInChecks.queue = [{ isError: true, content: [{ type: "text", text: "The sign-in was cancelled on GitHub." }] }];
    await click(button(el, "Check now"));
    expect(el.textContent).toContain("Sign-in stopped");
    await click(button(el, "Start again"));
    expect(el.textContent).not.toContain("Sign-in stopped");
  });

  it("shows the gh command when gh is installed", async () => {
    const { host, el } = await mount(resultOf(SIGNIN_GH));
    expect(el.textContent).toContain("gh auth login --web --hostname github.com");
    await click(button(el, "Check sign-in"));
    expect(host.calls.at(-1)).toEqual({ name: "github_status", arguments: {} });
    expect(el.textContent).toContain("Signed in to GitHub as @octo");
  });

  it("lists a noun's methods with their doc comments, tagged T1 and the build, with drift marked", async () => {
    const { host, el } = await mount(resultOf(API));
    expect(el.textContent).toContain("T1");
    expect(el.textContent).toContain("9.9.9");
    const rows = el.querySelectorAll('[data-testid="api-method"]');
    expect(rows).toHaveLength(2);
    expect(rows[1]?.textContent).toContain("New since modsmith's knowledge");
    expect(rows[0]?.textContent).not.toContain("New since");
    expect(el.textContent).toContain("$.ui.notify");
    await click(button(el, "$.ui.status"));
    expect(host.calls.at(-1)).toEqual({ name: "api_lookup", arguments: { name: "$.ui.status" } });
  });

  it("shows drift: added names open in api_lookup, removed ones are marked", async () => {
    const { host, el } = await mount(resultOf(DRIFT));
    expect(el.textContent).toContain("2 added, 1 removed");
    await click(button(el, "event tool.done"));
    expect(host.calls.at(-1)).toEqual({ name: "api_lookup", arguments: { name: "tool.done" } });
  });

  it("gives drift counts from the totals when the lists were cut", async () => {
    const { el } = await mount(resultOf({ ...DRIFT, removedTotal: 40 }));
    expect(el.textContent).toContain("2 added, 40 removed");
    expect(el.textContent).toContain("39 more not shown");
    expect(el.textContent).toContain("The tool's text answer gives the full counts.");
    expect(el.textContent).not.toContain("Run api_drift");
  });

  it("draws the compare table on its own", async () => {
    const { el } = await mount(resultOf(COMPARE));
    expect(el.querySelectorAll("th[scope=col]")).toHaveLength(3);
  });
});

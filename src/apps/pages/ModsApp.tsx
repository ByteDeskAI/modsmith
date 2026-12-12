/* The modsmith app: the composition root that connects the host to the pages.
 *
 * - The model tool's result is the first page: no extra round trip. Its `kind`
 *   says which page draws it.
 * - Every navigation is a tool call through the host. A view tool's data
 *   pushes its page; a plain tool's text (mod_source, find_capability,
 *   github_status) pushes a text page. Back pops.
 * - A failed call shows the tool's own words, and Back returns to the page
 *   that was there.
 * - A web link goes through the host (ui/open-link).
 */
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { failureText, viewState } from "@helms-ai/mcp-kit/view";
import { useConnectedView, useToolResult } from "@helms-ai/mcp-kit/view/react";
import { useCallback, useState } from "react";

import type { SignInData, ViewData } from "../../contract/mod-views.ts";
import { Shell } from "../components/Shell.tsx";
import { Failed, Loading } from "../components/ViewStatus.tsx";
import { Button } from "../components/ui.tsx";
import { copyText } from "../lib/clipboard.ts";
import type { Actions } from "./actions.ts";
import { ComparePage, GalleryPage, ModPage } from "./CatalogPages.tsx";
import { ApiPage, DriftPage, SignInPage, type SignInCheck, TechniquePage, TextPage } from "./DetailPages.tsx";
import { MatrixPage } from "./MatrixPage.tsx";

const KIND_LABEL: Record<ViewData["kind"], string> = {
  gallery: "Mods",
  mod: "Mod",
  compare: "Compare",
  matrix: "Capability matrix",
  technique: "Technique",
  signin: "GitHub sign-in",
  api: "Mod API",
  drift: "API drift",
};

type Page = ViewData | { kind: "text"; title: string; text: string };

const isViewData = (value: unknown): value is ViewData =>
  typeof value === "object" && value !== null && typeof (value as { kind?: unknown }).kind === "string" && (value as { kind: string }).kind in KIND_LABEL;

const textOf = (result: CallToolResult): string =>
  result.content
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => (b as { text: string }).text)
    .join("\n");

export function ModsApp() {
  const view = useConnectedView();
  const result = useToolResult();
  const [stack, setStack] = useState<Page[]>([]);
  const [nav, setNav] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [notice, setNotice] = useState<string | undefined>();
  // Each sign-in start is a fresh card: its own code, its own checks.
  const [signInRun, setSignInRun] = useState(0);

  const state = viewState(result);
  const first = (state === "ready" || state === "empty") && isViewData(result.data) ? result.data : undefined;
  const current: Page | undefined = stack.at(-1) ?? first;

  /** Calls a tool through the host; returns its answer, or puts its failure on screen. */
  const callTool = useCallback(
    async (name: string, args: Record<string, unknown>): Promise<CallToolResult | null> => {
      setNav({ busy: true, error: null });
      try {
        const answer = await view.callTool(name, args);
        if (answer.isError === true) {
          setNav({ busy: false, error: textOf(answer) || `${name} failed.` });
          return null;
        }
        setNav({ busy: false, error: null });
        return answer;
      } catch (error) {
        setNav({ busy: false, error: error instanceof Error ? error.message : String(error) });
        return null;
      }
    },
    [view],
  );

  const push = (page: Page, mode: "push" | "replace" = "push"): void =>
    setStack((pages) => (mode === "replace" && pages.length ? [...pages.slice(0, -1), page] : [...pages, page]));

  const act: Actions = {
    view: (tool, args, mode = "push") =>
      void callTool(tool, args).then((answer) => {
        if (!answer) return;
        if (isViewData(answer.structuredContent)) push(answer.structuredContent, mode);
        else setNav({ busy: false, error: `${tool} answered with no data the view can draw.` });
      }),
    text: (tool, args, title) =>
      void callTool(tool, args).then((answer) => {
        if (answer) push({ kind: "text", title, text: textOf(answer) });
      }),
    external: (url) =>
      void view.openRecord(url).then((outcome) => {
        if (!outcome.ok) setNotice(outcome.error);
      }),
    copy: (text, what) =>
      void copyText(text).then((outcome) => setNotice(outcome.ok ? `${what} ${what.endsWith("s") ? "are" : "is"} copied.` : outcome.error)),
    notify: setNotice,
  };

  /** One sign-in check, for the sign-in page's own polling: it never leaves the page. */
  const checkSignIn = async (): Promise<SignInCheck> => {
    try {
      const answer = await view.callTool("github_login", { check: true });
      if (answer.isError === true) return { error: textOf(answer) || "The sign-in check failed." };
      const data = answer.structuredContent;
      if (!isViewData(data) || data.kind !== "signin") return { error: "github_login answered with no sign-in state." };
      return { data: data as SignInData };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };

  const back = (): void => {
    if (nav.error !== null) setNav({ busy: false, error: null });
    else setStack((pages) => pages.slice(0, -1));
  };
  const canBack = stack.length > 0 || nav.error !== null;

  let body;
  let kind = "Loading";
  if (nav.error !== null) {
    kind = "Failed";
    body = (
      <Failed
        text={nav.error}
        action={
          <Button size="sm" onClick={back}>
            Back
          </Button>
        }
      />
    );
  } else if (nav.busy || state === "loading") {
    body = <Loading />;
  } else if (state === "failed") {
    kind = "Failed";
    body = <Failed text={failureText(result)} />;
  } else if (!current) {
    kind = "Failed";
    body = <Failed text="The tool answered with no data the view can draw." />;
  } else if (current.kind === "text") {
    kind = current.title;
    body = <TextPage title={current.title} text={current.text} />;
  } else {
    kind = KIND_LABEL[current.kind];
    switch (current.kind) {
      case "gallery":
        body = <GalleryPage data={current} act={act} />;
        break;
      case "mod":
        body = <ModPage data={current} act={act} />;
        break;
      case "compare":
        body = <ComparePage data={current} act={act} />;
        break;
      case "matrix":
        body = <MatrixPage data={current} act={act} />;
        break;
      case "technique":
        body = <TechniquePage data={current} act={act} />;
        break;
      case "signin":
        body = (
          <SignInPage
            key={`${signInRun}-${stack.length}`}
            data={current}
            act={act}
            check={checkSignIn}
            restart={() => {
              setSignInRun((n) => n + 1);
              act.view("github_login", {}, "replace");
            }}
          />
        );
        break;
      case "api":
        body = <ApiPage data={current} act={act} />;
        break;
      case "drift":
        body = <DriftPage data={current} act={act} />;
        break;
    }
  }

  return (
    <Shell
      kind={kind}
      canBack={canBack}
      onBack={back}
      onSearch={(query) => act.view("search_mods", { query })}
      busy={nav.busy || state === "loading"}
      notice={notice}
      onDismissNotice={() => setNotice(undefined)}
    >
      {body}
    </Shell>
  );
}

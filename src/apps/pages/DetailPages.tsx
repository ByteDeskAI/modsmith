/* The pages for one thing: copied code (extract_technique), the GitHub
 * sign-in card (github_login), the live API (api_lookup, api_drift) and the
 * text answer of a plain tool. */
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { ApiData, DriftData, SignInData, TechniqueData } from "../../contract/mod-views.ts";
import { Button, Callout, CodeBlock, Facts, Heading, Pill } from "../components/ui.tsx";
import { cx } from "../components/ui.tsx";
import { short } from "../lib/format.ts";
import type { Actions } from "./actions.ts";
import s from "./pages.module.css";

export function TechniquePage({ data, act }: { data: TechniqueData; act: Actions }) {
  const full = data.header ? `${data.header}\n${data.code}` : data.code;
  return (
    <>
      <Heading sub={`Lines ${data.fromLine}–${data.toLine} · ${data.repo} @ ${short(data.commit)}`}>{data.path}</Heading>
      {data.licenseWarning === "none" ? <Callout title="No license">{data.warning ?? "Its author grants no right to reuse this code."}</Callout> : null}
      {data.licenseWarning === "copyleft" ? <Callout title={`${data.license ?? "Copyleft"} license`}>{data.warning ?? "Your mod takes the same license."}</Callout> : null}
      <Facts
        rows={[
          [
            "Source",
            <Button variant="link" onClick={() => act.external(data.url)}>
              {`${data.repo}/${data.path}`}
            </Button>,
          ],
          ["Commit", data.commit],
          ["Author", data.author ?? "Unknown"],
          ["License", data.license ?? "None"],
          ...(data.page
            ? ([
                [
                  "Listed at",
                  <Button variant="link" onClick={() => act.external(data.page!)}>
                    claudemod.com
                  </Button>,
                ],
              ] as [string, ReactNode][])
            : []),
        ]}
      />
      <p className={s.muted}>Keep the attribution header when you paste this into your mod.</p>
      <CodeBlock code={full} label="the code with its attribution header" onCopy={() => act.copy(full, "The code and its attribution header")} />
    </>
  );
}

/** One check of the device sign-in, as the app reads it from github_login(check: true). */
export type SignInCheck = { data: SignInData } | { error: string };

export function SignInPage({ data, act, check, restart }: { data: SignInData; act: Actions; check: () => Promise<SignInCheck>; restart: () => void }) {
  const [state, setState] = useState<SignInData>(data);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const interval = useRef((data.intervalSec ?? 5) * 1000);
  const deadline = useRef(data.expiresInSec ? Date.now() + data.expiresInSec * 1000 : null);

  const run = async (): Promise<void> => {
    setChecking(true);
    const r = await check();
    setChecking(false);
    if ("error" in r) {
      setError(r.error);
      return;
    }
    if (r.data.state === "slow-down") interval.current += 5_000;
    setState((prev) => ({ ...prev, state: r.data.state, message: r.data.message, login: r.data.login }));
  };

  // Check on GitHub's own interval while a code is out; stop on done, on a failure, or when the code expires.
  const waiting = (state.state === "device" || state.state === "pending" || state.state === "slow-down") && error === null;
  useEffect(() => {
    if (!waiting || checking) return;
    if (deadline.current !== null && Date.now() > deadline.current) {
      setError("The code expired. Start again for a new one.");
      return;
    }
    const t = setTimeout(() => void run(), interval.current);
    return () => clearTimeout(t);
  }, [waiting, checking, state]);

  if (state.state === "gh") {
    return (
      <>
        <Heading sub="gh is installed, so it signs you in.">Sign in to GitHub</Heading>
        <p className={s.prose}>Run this in a terminal and follow the browser prompt. modsmith picks the token up from gh.</p>
        <CodeBlock code={state.command ?? ""} label="the gh command" onCopy={() => act.copy(state.command ?? "", "The command")} />
        <Button size="sm" onClick={() => act.text("github_status", {}, "GitHub sign-in status")}>
          Check sign-in
        </Button>
      </>
    );
  }
  if (state.state === "signed-in" || state.state === "done") {
    return (
      <>
        <Heading>Signed in to GitHub</Heading>
        <p className={s.prose} role="status">
          {state.message}
        </p>
      </>
    );
  }
  return (
    <>
      <Heading sub="Enter this code on GitHub to sign modsmith in.">Sign in to GitHub</Heading>
      <p className={s.bigCode} aria-label="Your code">
        {state.userCode ?? data.userCode}
      </p>
      <div className={s.bar}>
        <Button size="sm" onClick={() => act.copy(state.userCode ?? data.userCode ?? "", "The code")}>
          Copy code
        </Button>
        {data.verificationUri ? (
          <Button variant="primary" size="sm" onClick={() => act.external(data.verificationUri!)}>
            Open {data.verificationUri}
          </Button>
        ) : null}
      </div>
      {error !== null ? (
        <Callout title="Sign-in stopped">
          <p className={s.prose}>{error}</p>
          <Button size="sm" onClick={restart}>
            Start again
          </Button>
        </Callout>
      ) : (
        <>
          <p className={s.muted} role="status">
            {state.state === "device" ? "Waiting for you to enter the code. This view checks on its own." : state.message}
          </p>
          <Button size="sm" busy={checking} onClick={() => void run()}>
            Check now
          </Button>
        </>
      )}
    </>
  );
}

const firstPara = (doc: string): string => doc.split(/\n\s*\n/)[0] ?? doc;

export function ApiPage({ data, act }: { data: ApiData; act: Actions }) {
  const e = data.entry;
  return (
    <>
      <Heading sub={`${e.kind} · T1 (engine types) · Claude Code ${data.build ?? "(unknown build)"}`}>{e.name}</Heading>
      <div className={s.row}>
        <Pill tone="ok">T1</Pill>
        <Pill>{data.build ?? "unknown build"}</Pill>
        {e.drift ? <Pill tone="warn">New since modsmith's knowledge ({data.knowledgeBuild ?? "unknown"})</Pill> : null}
      </div>
      <p className={s.muted}>From {data.path}</p>
      <CodeBlock code={e.declaration} label={`the declaration of ${e.name}`} />
      {e.doc ? <p className={s.prose}>{e.doc}</p> : <p className={s.muted}>No doc comment.</p>}
      {data.methods.length ? (
        <>
          <h3 className={s.section}>Methods</h3>
          <ul className={s.list}>
            {data.methods.map((m) => (
              <li key={m.name} className={cx(s.item, m.drift && s.drifted)} data-testid="api-method">
                <div className={s.row}>
                  <Button variant="link" onClick={() => act.view("api_lookup", { name: m.name })}>
                    {m.name}
                  </Button>
                  {m.drift ? <Pill tone="warn">New since modsmith's knowledge</Pill> : null}
                </div>
                {m.doc ? <p className={s.summary}>{firstPara(m.doc)}</p> : <p className={s.muted}>No doc comment.</p>}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {data.removed.length ? (
        <Callout title={`Not in this build, but in modsmith's knowledge (${data.knowledgeBuild ?? "unknown"})`}>
          <p className={s.prose}>{data.removed.join(", ")}</p>
        </Callout>
      ) : null}
    </>
  );
}

/** "event tool.call" → "tool.call"; "type Clip" → "Clip"; "$.ui.toast" stays. */
const lookupName = (item: string): string => item.replace(/^(event|type) /, "");

/** "12 more not shown here. …" when a drift list was cut to fit the view; null when it is whole. */
const moreOf = (shown: number, total: number | undefined): string | null => (total !== undefined && total > shown ? `${total - shown} more not shown here. The tool's text answer gives the full counts.` : null);

export function DriftPage({ data, act }: { data: DriftData; act: Actions }) {
  const none = data.added.length === 0 && data.removed.length === 0;
  const added = data.addedTotal ?? data.added.length;
  const removed = data.removedTotal ?? data.removed.length;
  const moreAdded = moreOf(data.added.length, data.addedTotal);
  const moreRemoved = moreOf(data.removed.length, data.removedTotal);
  return (
    <>
      <Heading sub={`modsmith's knowledge: ${data.knowledgeBuild ?? "unknown"} · installed: ${data.build ?? "unknown build"}`}>API drift</Heading>
      {none ? (
        <p className={s.prose} role="status">
          No drift: every $ noun, method, event and top-level type matches.
        </p>
      ) : (
        <>
          <Callout title={`${added} added, ${removed} removed`}>Concepts that name a removed item may be out of date.</Callout>
          <h3 className={s.section}>Added in this build</h3>
          <div className={s.row}>
            {data.added.map((a) => (
              <Button key={a} variant="ghost" size="sm" onClick={() => act.view("api_lookup", { name: lookupName(a) })}>
                {a}
              </Button>
            ))}
            {data.added.length === 0 ? <span className={s.muted}>None</span> : null}
            {moreAdded ? <span className={s.muted}>{moreAdded}</span> : null}
          </div>
          <h3 className={s.section}>Removed since modsmith's knowledge</h3>
          <div className={s.row}>
            {data.removed.map((r) => (
              <Pill key={r} tone="warn">
                {r}
              </Pill>
            ))}
            {data.removed.length === 0 ? <span className={s.muted}>None</span> : null}
            {moreRemoved ? <span className={s.muted}>{moreRemoved}</span> : null}
          </div>
        </>
      )}
    </>
  );
}

export function TextPage({ title, text }: { title: string; text: string }) {
  return (
    <>
      <Heading>{title}</Heading>
      <pre className={s.prose}>{text}</pre>
    </>
  );
}

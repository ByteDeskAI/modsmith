// Claude Code build numbers ("2.1.345"). No file access: the Worker bundles
// this through the knowledge tools.

/** A build number: three dot-separated whole numbers. */
export const BUILD = /^\d+\.\d+\.\d+$/;

/** Orders two builds part by part: below zero when a is older, above when newer. */
export function compareBuilds(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/** True when `live` is a build newer than `checked`; false when either is not a build. */
export const isNewerBuild = (live: string | null, checked: string | null): boolean =>
  live !== null && checked !== null && BUILD.test(live) && BUILD.test(checked) && compareBuilds(live, checked) > 0;

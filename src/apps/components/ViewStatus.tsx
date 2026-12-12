/* What a view draws when it has no content: loading (the kit's static
 * skeleton, in a region a screen reader hears as loading) or failed (the
 * tool's own words, and a way back when there is one). */
import { ViewSkeleton } from "@helms-ai/mcp-kit/view/react";
import type { ReactNode } from "react";

import { EmptyState } from "./ui.tsx";

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true">
      <ViewSkeleton shape="cards" rows={3} columns={2} label={label} />
    </div>
  );
}

export function Failed({ text, action }: { text: string; action?: ReactNode }) {
  return <EmptyState title="This did not work" body={text} action={action} />;
}

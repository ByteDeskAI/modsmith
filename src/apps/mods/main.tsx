import { connectView } from "@helms-ai/mcp-kit/view";
import { ViewProvider } from "@helms-ai/mcp-kit/view/react";
import { createRoot } from "react-dom/client";

// The kit's tokens, in both themes; the host's style variables override them.
import "@helms-ai/mcp-kit/view/tokens.css";
import "../styles.css";
import { ModsApp } from "../pages/ModsApp.tsx";
import { VIEW } from "../view.config.ts";

// Connect once, outside React: under StrictMode a component would connect
// twice and the host would see two handshakes.
const view = connectView(VIEW);

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <ViewProvider view={view}>
      <ModsApp />
    </ViewProvider>,
  );
}

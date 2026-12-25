// Entity: Agent Integration
// Relationship: Registers the native CodeForest tab and its restore control with DeepSeek Harness.
import type { Context as ClientContext } from "@deepseek-ai/cordis";
import { useSyncExternalStore, useState } from "react";

import { SurfaceRoot } from "./surface-root.tsx";
import { WallGrip } from "../../../../src/codeforest/WallGrip.tsx";
import {
  getCodeForestWorkspaceRevision,
  subscribeCodeForestWorkspace,
} from "./workspace-lifecycle.ts";

const CODEFOREST_TAB_ID = "@codeforest/react-surface/codeforest";
const CODEFOREST_KIND = "codeforest";

export const inject = ["slots", "sidebarRightTabs", "sidebarRight"];

export function apply(ctx: ClientContext): void {
  ctx.effect(() =>
    ctx.sidebarRightTabs.register({
      id: CODEFOREST_TAB_ID,
      kind: CODEFOREST_KIND,
      title: () => "CodeForest",
      guide: [{
        id: "codeforest",
        order: 30,
        title: () => "CodeForest",
        description: () => "Entity categories and architectural CodeGraph",
      }],
    }),
  );
  ctx.effect(() =>
    ctx.slots.inject("sidebar.right.pane.tab", () =>
      ctx.slots.register({ name: "sidebar.right.pane.tab", key: CODEFOREST_TAB_ID }, SurfaceRoot),
    ),
  );
  function CodeForestRestoreGrip() {
    useSyncExternalStore(subscribeCodeForestWorkspace, getCodeForestWorkspaceRevision);
    const [pull, setPull] = useState(0);
    const sidebar = ctx.sidebarRight;
    if (sidebar.isExpanded() || sidebar.active()?.kind !== CODEFOREST_KIND) return null;
    return <div style={{ position: "fixed", inset: 0, zIndex: 80, pointerEvents: "none" }}>
      <WallGrip side="right" label="Open CodeForest"
        onToggle={() => sidebar.toggleExpanded()}
        onPull={setPull} pull={Math.max(-180, pull)} zIndex={81} />
    </div>;
  }
  ctx.effect(() =>
    ctx.slots.inject("shell.overlay", () =>
      ctx.slots.register({ name: "shell.overlay", id: "codeforest-restore-grip", order: 90 }, CodeForestRestoreGrip),
    ),
  );
}

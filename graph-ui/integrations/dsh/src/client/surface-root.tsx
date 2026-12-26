// Entity: Agent Integration
// Relationship: Mounts the shared React workspace on the native Harness surface and binds the loopback API.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Application from "../../../../src/codeforest/CodeForestApp";
import type { NativeGoalProjection, NativeTodo } from "../../../../src/codeforest/NativeGoal";
import { apiUrl, bindWorkspace } from "../../../../src/codeforest/api";
import { notifyCodeForestWorkspace } from "./workspace-lifecycle.ts";
import { readTrajectoryWork } from "./trajectory-work.ts";

import "./surface.css";
import "../../../../src/codeforest/CodeForestApp.css";
import "../../../../src/codeforest/GraphNavigation.css";
import "../../../../src/codeforest/NativeGoal.css";
import "../../../../src/codeforest/liquidFilm.css";
import "../../../../src/codeforest/editor.css";

// The Surface runs on the Harness origin; CodeForest's existing local service stays on 5288.
const SURFACE_ID = "codeforest.split";
window.__CODEFOREST_API_BASE__ = "http://127.0.0.1:5288";

declare global {
  interface Window {
    __DSH_REACT_SURFACE_STYLES__?: Record<string, string>;
  }
}

/**
 * The right-side workspace slot mounts outside the React Surface runtime's own
 * ShadowSurface. Reproduce that style boundary here so CodeForest's existing
 * stylesheet and tokens remain isolated from the Harness document.
 */
type SurfaceRootProps = {
  useTabInfo?: () => {
    sidebar: { expanded: boolean };
    tab: { visible: boolean };
  };
  useSessions?: <Selected>(selector: (state: {
    byId: Record<string, { cwd?: string } | undefined>;
    projectionsBySession?: Record<string, { values?: Readonly<Record<string, unknown>> } | undefined>;
  }) => Selected) => Selected;
  useTrajectory?: <Selected>(selector: (state: unknown) => Selected) => Selected;
  sessionId?: string;
};

export function SurfaceRoot({ useTabInfo, useSessions, useTrajectory, sessionId }: SurfaceRootProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [shadowRoot, setShadowRoot] = useState<ShadowRoot | null>(null);
  const tabInfo = useTabInfo?.();
  const directory = useSessions?.(state => {
    if (sessionId === undefined) return undefined;
    const projected = state.projectionsBySession?.[sessionId]?.values?.workingDirectory;
    if (typeof projected === "string") return projected;
    return state.byId[sessionId]?.cwd;
  });
  const nativeGoal = useSessions?.(state => sessionId === undefined
    ? null
    : state.projectionsBySession?.[sessionId]?.values?.goal ?? null) as NativeGoalProjection | null | undefined;
  const nativeTodos = useSessions?.(state => sessionId === undefined
    ? null
    : state.projectionsBySession?.[sessionId]?.values?.todos ?? null) as readonly NativeTodo[] | null | undefined;
  const sessionTitle = useSessions?.(state => sessionId === undefined
    ? undefined
    : state.projectionsBySession?.[sessionId]?.values?.title) as string | undefined;
  const trajectory = useTrajectory?.((state: unknown) => state) ?? null;
  const liveWork = useMemo(() => readTrajectoryWork(trajectory), [trajectory]);
  const boundDirectory = useRef<string | undefined>(undefined);
  const sessionDirectory = typeof directory === "string" ? directory : "";
  if (boundDirectory.current !== sessionDirectory) {
    bindWorkspace(sessionDirectory);
    boundDirectory.current = sessionDirectory;
  }
  const workspaceKey = JSON.stringify([sessionId ?? null, sessionDirectory]);
  const expanded = tabInfo?.sidebar.expanded !== false;
  const tabVisible = tabInfo?.tab.visible === true;

  useEffect(() => {
    notifyCodeForestWorkspace();
    return () => { notifyCodeForestWorkspace(); };
  }, [expanded, tabVisible]);

  useEffect(() => {
    if (!expanded || !tabVisible || !sessionId || !sessionDirectory) return;
    const url = apiUrl("/api/codeforest/dsh-surface");
    const token = crypto.randomUUID();
    const write = (id: string | null) => fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, sessionId: id }),
      keepalive: id === null,
    }).catch(() => {});
    void write(sessionId);
    const timer = window.setInterval(() => { void write(sessionId); }, 5000);
    return () => { window.clearInterval(timer); void write(null); };
  }, [expanded, tabVisible, sessionId, sessionDirectory]);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setShadowRoot(host.shadowRoot ?? host.attachShadow({ mode: "open" }));
  }, []);

  const styles = window.__DSH_REACT_SURFACE_STYLES__?.[SURFACE_ID] ?? "";

  return (
    <div
      ref={hostRef}
      className="codeforest-surface-host"
      style={{ width: "100%", height: "100%", minWidth: 0, minHeight: 0, overflow: "hidden" }}
    >
      {shadowRoot && expanded
        ? createPortal(
            <>
              <style>{styles}</style>
              <div id="dsh-react-surface-root">
                <div className="codeforest-surface">
                  <Application key={workspaceKey}
                    sessionId={sessionId} sessionTitle={typeof sessionTitle === "string" ? sessionTitle : undefined}
                    nativeGoal={nativeGoal} nativeTodos={nativeTodos} liveWork={liveWork} />
                </div>
              </div>
            </>,
            shadowRoot,
          )
        : null}
    </div>
  );
}

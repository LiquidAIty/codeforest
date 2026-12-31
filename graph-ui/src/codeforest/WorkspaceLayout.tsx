// Entity: Application Shell
// Relationship: Places the file graph and floating Inspector in the same workspace.
// Two workspace treatments: a regular page panel, or the real LiquidAIty RightGlassDrawer
// Inspector for the graph views. The contextual content is supplied by the active glyph.
import { createContext, useContext, type ReactNode } from 'react';
import RightGlassDrawer from './RightGlassDrawer';

export type InspectorPanelState = { open: boolean;wide:boolean;toggleWide:()=>void; onOpen: () => void; onClose: () => void };
export const InspectorPanelContext = createContext<InspectorPanelState | null>(null);

export default function WorkspaceLayout({
  className = '', contentClassName = '', sideClassName = '', contentLabel, sideLabel, side, children, inspector = false,
}: {
  className?: string; contentClassName?: string; sideClassName?: string;
  contentLabel: string; sideLabel: string; side: ReactNode; children: ReactNode; inspector?: boolean;
}) {
  const panel = useContext(InspectorPanelContext);
  if (inspector && panel) {
    return <div data-inspector-canvas="" className={`dg-workspace is-inspector-surface ${className}`.trim()}>
      <section className={`dg-workspace-content ${contentClassName}`.trim()} aria-label={contentLabel}>{children}</section>
      <RightGlassDrawer
        isOpen={panel.open} title="" onClose={panel.onClose} onOpen={panel.onOpen}
        compact wide={panel.wide} toggleWide={panel.toggleWide} storageKey="codeforest.inspector.v2" defaultWidth={240} minWidth={218} maxWidth={Number.MAX_SAFE_INTEGER}
        top={42} right={8} bottom={12} zIndex={30} maxHeight={332} collapsedLabel={null} openAriaLabel="Inspector"
        gripSide="right"
        dataTestId="codeforest-inspector">
        {side}
      </RightGlassDrawer>
    </div>;
  }
  return <div className={`dg-workspace ${className}`.trim()}>
    <section className={`dg-workspace-content ${contentClassName}`.trim()} aria-label={contentLabel}>{children}</section>
    <aside className={`dg-workspace-side ${sideClassName}`.trim()} aria-label={sideLabel}>{side}</aside>
  </div>;
}

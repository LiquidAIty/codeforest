// Entity: Application Shell
// Relationship: Draws the graph paper using the selected background and paper intensity.
// Reuses LiquidAIty's actual graph-paper substrate: 24px minor / 96px major grid,
// #A7B0BA at 14% / 22%, and its near-black glass surface. No local grid invention.
const MINOR_STEP = 24;
const MAJOR_STEP = 96;
const LINE_WIDTH = 1;
const PAPER = 'radial-gradient(circle at 18% 14%, rgba(55,173,170,0.09), transparent 34%), radial-gradient(circle at 78% 18%, rgba(242,166,74,0.045), transparent 36%), linear-gradient(180deg, rgba(50,65,84,0.12), transparent)';

export function GraphPaperBackground({ zIndex = 0, viewport = { x: 0, y: 0, zoom: 1 }, intensity = 100, background = 'var(--app-graph-paper, #0B0E12)' }: {
  zIndex?: number;
  viewport?: { x: number; y: number; zoom: number };
  intensity?: number;
  background?: string;
}) {
  const majorGap = MAJOR_STEP * viewport.zoom;
  const minorGap = MINOR_STEP * viewport.zoom;
  const lineWidth = LINE_WIDTH * viewport.zoom;
  const strength = Math.max(0, Math.min(100, intensity)) / 100;
  const minor = `rgb(var(--app-grid-rgb, 167 176 186) / ${0.14 * strength})`;
  const major = `rgb(var(--app-grid-rgb, 167 176 186) / ${0.22 * strength})`;
  return <div
    aria-hidden="true"
    className="dg-graph-paper"
    data-material="canvas"
    style={{
      position: 'absolute', inset: 0, zIndex, pointerEvents: 'none', backgroundColor: background,
      backgroundImage: [
        `linear-gradient(to right, ${minor} ${lineWidth}px, transparent ${lineWidth}px)`,
        `linear-gradient(to bottom, ${minor} ${lineWidth}px, transparent ${lineWidth}px)`,
        `linear-gradient(to right, ${major} ${lineWidth}px, transparent ${lineWidth}px)`,
        `linear-gradient(to bottom, ${major} ${lineWidth}px, transparent ${lineWidth}px)`,
        `var(--app-paper-wash, ${PAPER})`,
      ].join(','),
      backgroundSize: [
        `${minorGap}px ${minorGap}px`, `${minorGap}px ${minorGap}px`,
        `${majorGap}px ${majorGap}px`, `${majorGap}px ${majorGap}px`,
        'auto, auto, auto',
      ].join(','),
      backgroundPosition: [...Array(4).fill(`${viewport.x}px ${viewport.y}px`), '0 0, 0 0, 0 0'].join(','),
    }}
  />;
}

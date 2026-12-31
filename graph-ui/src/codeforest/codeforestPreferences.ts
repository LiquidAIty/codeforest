// Entity: Application Shell
// Relationship: Stores and validates display settings used by the shared file graph.
// One shared preference store for Settings and the contextual CodeGraph/graph controls.
// Appearance only: graph data, annotations and source files are never stored here.
import { useEffect, useState } from 'react';
import { KIND_COLORS } from './theme';

export const PREF_STORAGE = 'codeforest.preferences.v1';
export type MaterialColors = Record<keyof typeof KIND_COLORS | 'river',string>;
export type CodeForestPrefs = {
  paperIntensity: number;
  background: string;
  colors: MaterialColors;
  illumination: number;
  attraction:number;repulsion:number;labelDensity:number;
  nodeSize:number;
  markers:number;
  labelSize:number;
  edgeOpacity: number;
  riverThickness: number;
  nodeBudget: number | null;
  showLabels: boolean;
  transitions: boolean;
};
export const PREF_DEFAULTS: CodeForestPrefs = {
  paperIntensity: 100, background: '#0B0E12', colors: { ...KIND_COLORS, river: '#B78747' },
  attraction:100,repulsion:100,labelDensity:24, nodeSize:100, markers:100, labelSize:13, illumination: 100, edgeOpacity: 100, riverThickness: 100, nodeBudget: null, showLabels: false, transitions: true,
};
const clamp = (value: unknown, fallback: number): number => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Number(value))) : fallback;
let cached = read();
function read(): CodeForestPrefs {
  if (typeof window === 'undefined') return { ...PREF_DEFAULTS, colors: { ...PREF_DEFAULTS.colors } };
  try {
    const legacy = JSON.parse(localStorage.getItem('codeforest.codegraph.render.v1') || 'null') as Partial<CodeForestPrefs> | null;
    const raw = (JSON.parse(localStorage.getItem(PREF_STORAGE) || 'null') as Partial<CodeForestPrefs> | null) || legacy;
    if (!raw) return { ...PREF_DEFAULTS, colors: { ...PREF_DEFAULTS.colors } };
    const colors = raw.colors && typeof raw.colors === 'object' ? raw.colors : PREF_DEFAULTS.colors;
    return {
      paperIntensity: clamp(raw.paperIntensity, PREF_DEFAULTS.paperIntensity),
      background: typeof raw.background === 'string' && /^#[\da-f]{6}$/i.test(raw.background) ? raw.background : PREF_DEFAULTS.background,
      colors: { ...PREF_DEFAULTS.colors, ...colors,
        river: typeof colors.river==='string'&&/^#[\da-f]{6}$/i.test(colors.river)?colors.river:PREF_DEFAULTS.colors.river,
        ...(colors.doc?.toUpperCase()==='#83B6D8'?{doc:KIND_COLORS.doc}:{}),
        ...(colors.skill?.toUpperCase()==='#B19AD9'?{skill:KIND_COLORS.skill}:{}),
      },
      attraction: Math.max(5, Math.min(200,Number(raw.attraction)||100)),
      repulsion: Math.max(5, Math.min(200,Number(raw.repulsion)||100)),
      labelDensity: Math.max(1,Math.min(100,Number(raw.labelDensity)||24)),
      nodeSize: Math.max(30,Math.min(200,Number(raw.nodeSize)||100)),
      markers: typeof raw.markers==='number' ? Math.max(0,Math.min(200,raw.markers)) : 100,
      labelSize: Math.max(9,Math.min(22,Number(raw.labelSize)||13)),
      illumination: clamp(raw.illumination, PREF_DEFAULTS.illumination),
      edgeOpacity: clamp(raw.edgeOpacity, PREF_DEFAULTS.edgeOpacity),
      riverThickness: Math.max(50,Math.min(200,Number(raw.riverThickness)||PREF_DEFAULTS.riverThickness)),
      nodeBudget: typeof raw.nodeBudget === 'number' && Number.isFinite(raw.nodeBudget) ? Math.max(1, Math.round(raw.nodeBudget)) : null,
      showLabels: raw.showLabels === true,
      transitions: raw.transitions !== false,
    };
  } catch { return { ...PREF_DEFAULTS, colors: { ...PREF_DEFAULTS.colors } }; }
}
export function getPrefs(): CodeForestPrefs { return cached; }
export function setPrefs(patch: Partial<CodeForestPrefs>): void {
  cached = { ...cached, ...patch, colors: { ...cached.colors, ...(patch.colors || {}) } };
  cached.paperIntensity = clamp(cached.paperIntensity, PREF_DEFAULTS.paperIntensity);
  try { localStorage.setItem(PREF_STORAGE, JSON.stringify(cached)); } catch { /* session-only */ }
  window.dispatchEvent(new CustomEvent('codeforest:preferences'));
}
export function resetPrefs(): void {
  cached = { ...PREF_DEFAULTS, colors: { ...PREF_DEFAULTS.colors } };
  try { localStorage.removeItem(PREF_STORAGE); } catch { /* session-only */ }
  window.dispatchEvent(new CustomEvent('codeforest:preferences'));
}
export function useCodeForestPrefs(): [CodeForestPrefs, (patch: Partial<CodeForestPrefs>) => void, () => void] {
  const [value, setValue] = useState(getPrefs);
  useEffect(() => {
    const sync = (event: Event): void => { if (event.type === 'storage') cached = read(); setValue(getPrefs()); };
    window.addEventListener('codeforest:preferences', sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener('codeforest:preferences', sync); window.removeEventListener('storage', sync); };
  }, []);
  return [value, setPrefs, resetPrefs];
}

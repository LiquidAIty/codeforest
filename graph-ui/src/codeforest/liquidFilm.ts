// Entity: Application Shell
// Relationship: Derives the glass and background colors, reflection and blur from the chosen film.
import type { CSSProperties } from 'react';

export const films = {
  smoke: 'Smoke',
  approved: 'Dark Blue',
  clear: 'Clear Film',
  black: 'Black Film',
  aqua: 'Aqua Film',
  amethyst: 'Amethyst Film',
  solar: 'Solar Gold Film',
  custom: 'Custom Film',
} as const;

export type Film = {
  preset: keyof typeof films;
  tint: string;
  transmission: number;
  density: number;
  blur: number;
  reflection: number;
  reduced: boolean;
  graph: boolean;
};

export const approvedGlass: Film = {
  preset: 'approved', tint: '#498da6', transmission: 70, density: 10, blur: 3, reflection: 55, graph:true, reduced: false,
};

export const smokeGlass: Film = {
  ...approvedGlass, preset: 'smoke', density: 29, blur: 6,
};
export const blackGlass: Film = { ...smokeGlass, preset: 'black', transmission: 90, density: 0, blur: 6 };

const swatches = {
  approved: '#173a6c', smoke: '#1f1f1f',
  clear: '#858585', black: '#000000', aqua: '#3399af', amethyst: '#9865cd', solar: '#d99535',
};

export function filmSwatch(film: Pick<Film, 'preset' | 'tint'>): string {
  return film.preset === 'custom' ? film.tint : swatches[film.preset];
}

export function validFilm(value: unknown, defaults = approvedGlass): Film {
  const v = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const number = (key: 'transmission' | 'density' | 'blur' | 'reflection', min: number, max: number) => {
    const n = v[key];
    return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : defaults[key];
  };
  return {
    preset: typeof v.preset === 'string' && Object.prototype.hasOwnProperty.call(films, v.preset)
      ? v.preset as Film['preset'] : defaults.preset,
    tint: typeof v.tint === 'string' && /^#[\da-f]{6}$/i.test(v.tint) ? v.tint : defaults.tint,
    transmission: number('transmission', 30, 90),
    density: number('density', 0, 40),
    blur: number('blur', 0, 8),
    reflection: number('reflection', 0, 100),
    graph: v.graph !== false,
    reduced: typeof v.reduced === 'boolean' ? v.reduced : defaults.reduced,
  };
}

// Each ID comes from the authenticated owner's projects list. Never hydrate
// another customer's global preference or trust an arbitrary URL parameter.
export function filmPreferenceKey(projectId: string) {
  return projectId ? 'workspace.finish.v2.' + encodeURIComponent(projectId) : '';
}

export function readFilm(key: string): Film | null {
  if (key) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return validFilm(JSON.parse(raw), blackGlass);
    } catch { /* Unavailable storage falls back to the template. */ }
  }
  return null;
}

export async function templateFilm(projectId: string, data: DOMStringMap): Promise<Film> {
  // The existing host emits "approved" even for sites with no chosen film.
  // Keep that id selectable for explicit Project choices. Reset starts on Smoke.
  const site = validFilm({ preset: data.film === 'approved' ? 'smoke' : data.film, tint: data.filmTint,
    transmission: data.filmTransmission ? Number(data.filmTransmission) : undefined }, blackGlass);
  if (!projectId || !data.projectFilms || !globalThis.crypto?.subtle) return site;
  try {
    const bytes = new TextEncoder().encode(projectId);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const name = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    return validFilm(JSON.parse(data.projectFilms)?.[name], site);
  } catch { return site; }
}

export function filmTokens(film: Film): CSSProperties {
  const tint = filmSwatch(film);
  const channels = [1, 3, 5].map(offset => parseInt(tint.slice(offset, offset + 2), 16));
  // Bound luminance of a bright custom tint without changing transmission.
  const peak = Math.max(160, ...channels);
  const pigment = channels.map(c => Math.round(c * 0.54 * 160 / peak));
  const reflection = film.reflection / 100;
  const coating = (strength: number) => `rgb(${channels.map(c => Math.round(178 + c * 0.30)).join(' ')} / ${strength * reflection})`;
  const variables: Record<string, string> = {
    '--film-highlight': coating(0.74),
    '--film-reflection': coating(0.16),
    '--film-edge': coating(0.49),
    '--film-edge-shift': '1px',
    '--film-settle': 'cubic-bezier(.2,.68,.18,1)',
  };
  let inspectorAlpha = 1;
  for (const [role, thickness] of [['main', 1.35], ['inspector', 1], ['tool', 0.7]] as const) {
    const transmitted = film.transmission / 100 * 10 ** (-film.density * thickness / 100);
    const alpha = (1 - transmitted).toFixed(4);
    if (role === 'inspector') inspectorAlpha = Number(alpha);
    // The approved host material deliberately uses the original fallback tokens.
    if (film.preset === 'approved') continue;
    const tintAt = (factor: number) => `rgb(${pigment.map(c => Math.round(c * factor)).join(' ')} / ${alpha})`;
    const smoke = `rgb(31 31 31 / ${alpha})`;
    variables['--film-' + role + '-fill'] = film.preset === 'smoke'
      ? `linear-gradient(${smoke}, ${smoke})`
      : `linear-gradient(154deg, ${tintAt(0.92)}, ${tintAt(0.51)} 85%)`;
    variables['--film-' + role + '-filter'] = `blur(${(film.blur * thickness).toFixed(2)}px) saturate(112%)`;
    if (role !== 'tool') variables['--film-' + role + '-thickness'] = thickness + 'px';
  }
  // A lighter tint keeps text and evidence colors readable on the far surface.
  variables['--film-graph-fill'] = 'rgb(' + pigment.join(' ') + ' / '+(inspectorAlpha*.53).toFixed(3)+')';
  variables['--film-graph-softness'] = (film.blur*.075).toFixed(2)+'px';
  variables['--film-graph-glint'] = coating(.065);
  return variables as CSSProperties;
}

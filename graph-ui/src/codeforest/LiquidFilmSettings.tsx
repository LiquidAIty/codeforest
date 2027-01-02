// Entity: Application Shell
// Relationship: Applies the shared host atmosphere and Liquid Film tokens and owns the one Appearance editor in CodeForest Settings.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type HTMLAttributes } from 'react';
import ButterflyWheel from './ButterflyWheel';
import {
  defaultFilm, defaultTheme, filmPreferenceKey, filmTokens, readFilm, readTheme, templateFilm,
  themePreferenceKey, themeTokens, validFilm, validTheme, type Film, type Theme,
} from './liquidFilm';

export type AgentActivity = 'idle' | 'running';
type Settings = {
  film: Film; update: (value: Film | null) => void; theme: Theme; updateTheme: (value: Theme | null) => void;
  saved: boolean; themeSaved: boolean; temporary: boolean;
};
const Appearance = createContext<Settings | null>(null);
export function useLiquidFilmAppearance() { return useContext(Appearance); }

export function WorkspaceFilm({
  projectId, hostFilm, hostFilmSaved = false, hostFilmTemporary = false, onHostFilmChange,
  hostTheme, hostThemeSaved = false, hostThemeTemporary = false, onHostThemeChange,
  activity = 'idle', style, children, ...props
}: HTMLAttributes<HTMLDivElement> & {
  projectId: string;
  hostFilm?: Film; hostFilmSaved?: boolean; hostFilmTemporary?: boolean; onHostFilmChange?: (value: Film | null) => void;
  hostTheme?: Theme; hostThemeSaved?: boolean; hostThemeTemporary?: boolean; onHostThemeChange?: (value: Theme | null) => void;
  activity?: AgentActivity;
}) {
  const key = filmPreferenceKey(projectId);
  const themeKey = themePreferenceKey(projectId);
  const [choice, setChoice] = useState(() => ({ key, override: readFilm(key), temporary: false }));
  const [colourChoice, setColourChoice] = useState(() => ({ key: themeKey, override: readTheme(themeKey), temporary: false }));
  const [defaults, setDefaults] = useState({ key: '', film: defaultFilm });
  useEffect(() => {
    let current = true;
    void templateFilm(projectId, document.body.dataset).then(film => {
      if (current) setDefaults({ key, film });
    });
    const restore = () => {
      setChoice({ key, override: readFilm(key), temporary: false });
      setColourChoice({ key: themeKey, override: readTheme(themeKey), temporary: false });
    };
    restore();
    const sync = (event: StorageEvent) => { if (event.key === key || event.key === themeKey || event.key === null) restore(); };
    window.addEventListener('storage', sync);
    return () => { current = false; window.removeEventListener('storage', sync); };
  }, [key, themeKey, projectId]);
  const filmOverride = choice.key === key ? choice.override : null;
  const localFilm = filmOverride ?? (defaults.key === key ? defaults.film : defaultFilm);
  const film = hostFilm ?? localFilm;
  const themeOverride = colourChoice.key === themeKey ? colourChoice.override : null;
  const localTheme = themeOverride ?? defaultTheme;
  const theme = hostTheme ?? localTheme;
  const tokens = useMemo(() => ({ ...filmTokens(film, theme), ...themeTokens(theme) }), [film, theme]);
  const updateLocal = useCallback((value: Film | null) => {
    if (!key) return;
    let temporary = false;
    const next = value ? validFilm(value) : null;
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch { temporary = true; }
    setChoice({ key, override: next, temporary });
  }, [key]);
  const updateThemeLocal = useCallback((value: Theme | null) => {
    if (!themeKey) return;
    let temporary = false;
    const next = value ? validTheme(value) : null;
    try {
      if (next) localStorage.setItem(themeKey, JSON.stringify(next));
      else localStorage.removeItem(themeKey);
    } catch { temporary = true; }
    setColourChoice({ key: themeKey, override: next, temporary });
  }, [themeKey]);
  const update = hostFilm ? (value: Film | null) => onHostFilmChange?.(value) : updateLocal;
  const updateTheme = hostTheme ? (value: Theme | null) => onHostThemeChange?.(value) : updateThemeLocal;
  const settings: Settings = {
    film, update, theme, updateTheme,
    saved: hostFilm ? hostFilmSaved : !!filmOverride,
    themeSaved: hostTheme ? hostThemeSaved : !!themeOverride,
    temporary: (hostFilm ? hostFilmTemporary : choice.temporary)
      || (hostTheme ? hostThemeTemporary : colourChoice.temporary),
  };
  return (
    <Appearance.Provider value={settings}>
      <div {...props} data-liquid-film="" data-film-edge="application" data-agent-activity={activity}
        data-reduce-transparency={film.reduced || undefined} style={{ ...style, ...tokens }}>
        {children}
      </div>
    </Appearance.Provider>
  );
}

export function LiquidFilmSettings() {
  const settings = useContext(Appearance);
  if (!settings) return null;
  const { film, update, theme, updateTheme, saved, themeSaved, temporary } = settings;
  const change = (delta: Partial<Film>) => update(validFilm({ ...film, ...delta }));
  const range = (key: 'transmission' | 'blur' | 'density' | 'reflection', label: string,
    min: number, max: number, unit: string) => (
      <label className="film-range">
        <span>{label}</span>
        <input aria-label={label} type="range" min={min} max={max} value={film[key]}
          onChange={event => change({ [key]: event.currentTarget.valueAsNumber })}/>
        <output>{film[key]}{unit}</output>
      </label>
    );
  const reset = () => {
    if (saved) update(null);
    if (themeSaved) updateTheme(null);
  };
  return (
    <fieldset className="film-settings">
      <legend>Appearance</legend>
      <ButterflyWheel value={theme} onChange={value => updateTheme(validTheme(value))} />
      {!film.reduced && <>
        {range('transmission', 'Transmission', 30, 90, '%')}
        {range('density', 'Density', 0, 40, '')}
        {range('blur', 'Blur', 0, 8, ' px')}
        {range('reflection', 'Reflection', 0, 100, '%')}
      </>}
      {film.reduced && <small className="film-note" role="status">Optics off while transparency is reduced.</small>}
      <div className="film-options">
        <label><input type="checkbox" checked={film.reduced}
          onChange={event => change({ reduced: event.currentTarget.checked })}/> Reduce transparency</label>
        {(saved || themeSaved) && <button type="button" title="Use the shared appearance defaults" onClick={reset}>Reset</button>}
      </div>
      {temporary && <small role="status">Browser storage unavailable. Changes last for this session.</small>}
    </fieldset>
  );
}

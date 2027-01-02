// Entity: Application Shell
// Relationship: Applies the shared host lunar appearance tokens and owns the one Appearance editor in CodeForest Settings.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes } from 'react';
import ButterflyWheel from './ButterflyWheel';
import {
  defaultFilm, defaultTheme, derivePerimeterState, filmPreferenceKey, filmTokens, lunarDirection,
  readFilm, readTheme, resolvedTheme, sampleHarmony, templateFilm, themePreferenceKey, themeTokens,
  validFilm, validTheme, wheelSectionAt, WHEEL_SECTIONS,
  type Film, type MoonObservation, type Theme,
} from './liquidFilm';

export type AgentActivity = 'idle' | 'running';
type Settings = {
  film: Film; update: (value: Film | null) => void; theme: Theme; updateTheme: (value: Theme | null) => void;
  saved: boolean; themeSaved: boolean; temporary: boolean; observation: MoonObservation | null;
};
const Appearance = createContext<Settings | null>(null);
export function useLiquidFilmAppearance() { return useContext(Appearance); }

export function WorkspaceFilm({
  projectId, hostFilm, hostFilmSaved = false, hostFilmTemporary = false, onHostFilmChange,
  hostTheme, hostThemeSaved = false, hostThemeTemporary = false, onHostThemeChange,
  observation = null, activity = 'idle', perimeter = hostTheme === undefined, style, children, ...props
}: HTMLAttributes<HTMLDivElement> & {
  projectId: string;
  hostFilm?: Film; hostFilmSaved?: boolean; hostFilmTemporary?: boolean; onHostFilmChange?: (value: Film | null) => void;
  hostTheme?: Theme; hostThemeSaved?: boolean; hostThemeTemporary?: boolean; onHostThemeChange?: (value: Theme | null) => void;
  observation?: MoonObservation | null;
  activity?: AgentActivity;
  perimeter?: boolean;
}) {
  const key = filmPreferenceKey(projectId);
  const themeKey = themePreferenceKey(projectId);
  const [choice, setChoice] = useState(() => ({ key, override: readFilm(key), temporary: false }));
  const [colourChoice, setColourChoice] = useState(() => ({ key: themeKey, override: readTheme(themeKey), temporary: false }));
  const [defaults, setDefaults] = useState({ key: '', film: defaultFilm });
  const root = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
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
  useEffect(() => {
    if (!perimeter) return;
    const node = root.current;
    if (!node) return;
    const measure = () => setViewport(current =>
      current.width === node.clientWidth && current.height === node.clientHeight
        ? current : { width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(node);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [perimeter]);
  const filmOverride = choice.key === key ? choice.override : null;
  const localFilm = filmOverride ?? (defaults.key === key ? defaults.film : defaultFilm);
  const film = hostFilm ?? localFilm;
  const themeOverride = colourChoice.key === themeKey ? colourChoice.override : null;
  const localTheme = themeOverride ?? defaultTheme;
  const theme = hostTheme ?? localTheme;
  const activeTheme = useMemo(() => resolvedTheme(theme, observation), [theme, observation]);
  const tokens = useMemo(
    () => ({ ...filmTokens(film, activeTheme, observation), ...themeTokens(activeTheme, observation, film) }),
    [film, activeTheme, observation],
  );
  const perimeterState = perimeter && observation && viewport.width > 0 && viewport.height > 0
    ? derivePerimeterState(observation.dayProgress, viewport.width, viewport.height,
      Math.min(28, viewport.width * 0.025, viewport.height * 0.025))
    : null;
  const clock: CSSProperties | undefined = perimeterState && observation ? {
    '--app-clock-x': `${(perimeterState.x / viewport.width * 100).toFixed(3)}%`,
    '--app-clock-y': `${(perimeterState.y / viewport.height * 100).toFixed(3)}%`,
    '--app-clock-duration': `${Math.max(1000, (observation.nextAt ?? (observation.now ?? Date.now()) + 120_000) - (observation.now ?? Date.now()))}ms`,
  } as CSSProperties : undefined;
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
    film, update, theme: activeTheme, updateTheme, observation,
    saved: hostFilm ? hostFilmSaved : !!filmOverride,
    themeSaved: hostTheme ? hostThemeSaved : !!themeOverride,
    temporary: (hostFilm ? hostFilmTemporary : choice.temporary)
      || (hostTheme ? hostThemeTemporary : colourChoice.temporary),
  };
  return (
    <Appearance.Provider value={settings}>
      <div ref={root} {...props} data-liquid-film="" data-film-edge="application" data-perimeter={perimeter ? 'on' : undefined} data-agent-activity={activity}
        data-lunar-mode={theme.mode} data-optical={film.optical ? 'on' : undefined}
        data-reduce-transparency={film.reduced || undefined}
        style={{ ...style, ...tokens, ...clock }}>
        {children}
        {perimeter ? <div className="film-frost" aria-hidden="true" /> : null}
        {perimeterState ? <div className="film-perimeter" aria-hidden="true" /> : null}
      </div>
    </Appearance.Provider>
  );
}

export function LiquidFilmSettings() {
  const settings = useContext(Appearance);
  if (!settings) return null;
  const { film, update, theme, updateTheme, saved, themeSaved, temporary, observation } = settings;
  const change = (delta: Partial<Film>) => update(validFilm({ ...film, ...delta }));
  const sample = sampleHarmony(theme.position);
  const section = wheelSectionAt(theme.position);
  const effectiveMode = observation ? theme.mode : 'locked';
  const range = (
    key: 'transmission' | 'blur' | 'density' | 'reflection' | 'atmosphereIntensity' | 'frostIntensity' | 'perimeterBrightness' | 'opticalBrightness',
    label: string, min: number, max: number, unit: string,
  ) => (
    <label className="film-range">
      <span>{label}</span>
      <input aria-label={label} type="range" min={min} max={max} value={film[key]}
        onChange={event => change({ [key]: event.currentTarget.valueAsNumber })}/>
      <output>{film[key]}{unit}</output>
    </label>
  );
  const reset = () => { update(null); updateTheme(null); };
  const clockMinutes = observation ? Math.floor(observation.dayProgress * 1440) % 1440 : 0;
  const clockLabel = `${String(Math.floor(clockMinutes / 60)).padStart(2, '0')}:${String(clockMinutes % 60).padStart(2, '0')}`;
  const clock = observation ? derivePerimeterState(observation.dayProgress, 124, 30, 5) : null;
  const mode = (value: 'locked' | 'lunar', label: string) => (
    <label>
      <input type="radio" name="film-lunar-mode" checked={effectiveMode === value}
        onChange={() => updateTheme(validTheme({
          mode: value, position: value === 'locked' ? theme.position : theme.position,
        }))}/>
      {label}
    </label>
  );
  return (
    <fieldset className="film-settings">
      <legend>Appearance</legend>
      <ButterflyWheel value={theme} onChange={position => updateTheme(validTheme({ mode: 'locked', position }))}/>
      <div className="film-swatches" aria-label="Active lunar colours">
        <span><i style={{ background: sample.atmosphere }} />Atmosphere <code>{sample.atmosphere.toUpperCase()}</code></span>
        <span><i style={{ background: sample.film }} />Film <code>{sample.film.toUpperCase()}</code></span>
        <span><i style={{ background: sample.illumination }} />Illumination <code>{sample.illumination.toUpperCase()}</code></span>
      </div>
      <div className="film-lunar-readout">
        <span>Section {section + 1} / {WHEEL_SECTIONS}</span>
        {observation && <span>{lunarDirection(observation.phase)} · {Math.round(observation.illumination * 100)}%</span>}
      </div>
      {observation && <svg className="film-clock" viewBox="0 0 124 30" role="img" aria-label={`Earth clock ${clockLabel}`}>
        <rect x="1" y="1" width="122" height="28" rx="5"/>
        <circle cx={1 + (clock?.x ?? 0)} cy={1 + (clock?.y ?? 0)} r="2.2"/>
      </svg>}
      {observation && <div className="film-modes" role="group" aria-label="Lunar mode">
        {mode('locked', 'Locked')}
        {mode('lunar', 'Lunar')}
      </div>}
      {!film.reduced && <>
        {range('transmission', 'Transmission', 30, 90, '%')}
        {range('density', 'Density', 0, 40, '')}
        {range('blur', 'Blur', 0, 8, ' px')}
        {range('reflection', 'Reflection', 0, 100, '%')}
        {range('atmosphereIntensity', 'Atmosphere intensity', 0, 100, '%')}
        {range('frostIntensity', 'Frost intensity', 0, 100, '%')}
        {range('perimeterBrightness', 'Perimeter brightness', 0, 100, '%')}
        {film.optical && range('opticalBrightness', 'Optical brightness', 0, 100, '%')}
      </>}
      {film.reduced && <small className="film-note" role="status">Optics off while transparency is reduced.</small>}
      <div className="film-modes">
        <label><input type="checkbox" checked={film.reduced}
          onChange={event => change({ reduced: event.currentTarget.checked })}/> Reduce transparency</label>
        <label className="film-optical" title="Experimental transparent-display profile; rendering depends on the display or compositor. Keeps the same lunar clock.">
          <input type="checkbox" checked={film.optical}
            onChange={event => change({ optical: event.currentTarget.checked })}/> Optical film <small>Experimental</small>
        </label>
      </div>
      <button type="button" className="film-reset" title="Restore the shared appearance defaults"
        disabled={!saved && !themeSaved} onClick={reset}>Restore defaults</button>
      {temporary && <small role="status">Browser storage unavailable. Changes last for this session.</small>}
    </fieldset>
  );
}

// @vitest-environment jsdom
// Entity: Application Shell
// Relationship: Verifies the 29-section, three-band ButterflyWheel, host callbacks, lunar controls and shared optical tokens inside CodeForest Settings.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiquidFilmSettings, WorkspaceFilm } from './LiquidFilmSettings';
import {
  BUTTERFLY_WHEEL, defaultFilm, defaultTheme, filmPreferenceKey, filmTokens, themePreferenceKey,
  themeTokens, validFilm, validTheme, wheelSectionCenter, type Film, type MoonObservation, type Theme,
} from './liquidFilm';

let root: Root | null = null;
let host: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  host.remove();
  localStorage.removeItem(filmPreferenceKey('repo'));
  localStorage.removeItem(themePreferenceKey('repo'));
  delete document.body.dataset.filmTransmission;
  vi.unstubAllGlobals();
});

const hosted: Film = { ...defaultFilm, transmission: 66, reflection: 40 };
const hostedTheme: Theme = { mode: 'locked', position: wheelSectionCenter(3) };
const observation: MoonObservation = { phase: 0.25, illumination: 0.5, daylight: 1, dayProgress: 0.5 };

describe('Liquid Film settings in CodeForest', () => {
  it('renders exactly 29 accessible, three-band wheel sections and calls the host with the chosen section position', async () => {
    const change = vi.fn();
    const changeTheme = vi.fn();
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo" hostFilm={hosted} hostTheme={hostedTheme}
        hostFilmSaved hostThemeSaved onHostFilmChange={change} onHostThemeChange={changeTheme}>
        <LiquidFilmSettings />
      </WorkspaceFilm>,
    ));
    expect(host.querySelector('select')).toBeNull();
    const radios = [...host.querySelectorAll<SVGGElement>('[role="radio"]')];
    expect(radios).toHaveLength(29);
    expect(radios.every(radio => radio.querySelectorAll('path').length === 3)).toBe(true);
    expect(radios.find(radio => radio.getAttribute('aria-checked') === 'true')?.getAttribute('aria-label'))
      .toBe('Section 4 of 29: Ultraviolet to Orchid');
    expect(host.querySelectorAll('.butterfly-wheel-tick')).toHaveLength(29);
    expect(radios[0].querySelectorAll('path')[0].getAttribute('fill')).toBe(BUTTERFLY_WHEEL[0].atmosphere);
    expect(radios[0].querySelectorAll('path')[1].getAttribute('fill')).toBe(BUTTERFLY_WHEEL[0].film);
    expect(radios[0].querySelectorAll('path')[2].getAttribute('fill')).toBe(BUTTERFLY_WHEEL[0].illumination);
    actuate(() => radios[2].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(changeTheme).toHaveBeenLastCalledWith({ mode: 'locked', position: BUTTERFLY_WHEEL[2].position });
    expect(change).not.toHaveBeenCalled();
    actuate(() => radios[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(changeTheme).toHaveBeenLastCalledWith({ mode: 'locked', position: BUTTERFLY_WHEEL[3].position });
  });

  it('keeps host film authoritative, exposes only the necessary sliders and calls the host callbacks', async () => {
    const change = vi.fn();
    const changeTheme = vi.fn();
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo" hostFilm={hosted} hostTheme={hostedTheme}
        hostFilmSaved hostThemeSaved onHostFilmChange={change} onHostThemeChange={changeTheme}>
        <LiquidFilmSettings />
      </WorkspaceFilm>,
    ));
    const inputs = [...host.querySelectorAll<HTMLInputElement>('.film-range input')];
    expect(inputs.map(input => input.getAttribute('aria-label'))).toEqual([
      'Transmission', 'Density', 'Blur', 'Reflection', 'Atmosphere intensity', 'Frost intensity', 'Perimeter brightness',
    ]);
    expect(inputs).toHaveLength(7);
    actuate(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[0], '61');
      inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ transmission: 61 }));
    actuate(() => [...host.querySelectorAll<HTMLInputElement>('.film-range input')].find(input => input.getAttribute('aria-label') === 'Atmosphere intensity')!
      .dispatchEvent(new Event('input', { bubbles: true })));
    const optical = [...host.querySelectorAll<HTMLLabelElement>('.film-optical input')][0];
    actuate(() => optical.click());
    expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ optical: true }));
    const reset = host.querySelector<HTMLButtonElement>('.film-reset')!;
    actuate(() => reset.click());
    expect(change).toHaveBeenLastCalledWith(null);
    expect(changeTheme).toHaveBeenLastCalledWith(null);
  });

  it('shows lunar and clock state only from the host observation and locks at the currently displayed position', async () => {
    const changeTheme = vi.fn();
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo" hostFilm={hosted} hostTheme={{ mode: 'lunar', position: 0 }}
        observation={observation} onHostThemeChange={changeTheme}>
        <LiquidFilmSettings />
      </WorkspaceFilm>,
    ));
    expect(host.querySelector('.film-lunar-readout')?.textContent).toContain('Section 8 / 29');
    expect(host.querySelector('.film-lunar-readout')?.textContent).toContain('waxing');
    expect(host.querySelector('.film-clock')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.parentElement?.textContent).toContain('Lunar');
    actuate(() => {
      const locked = [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(input => input.nextSibling?.textContent === 'Locked')!;
      locked.click();
    });
    expect(changeTheme).toHaveBeenLastCalledWith({ mode: 'locked', position: 0.25 });
  });

  it('uses local CodeForest state only when standalone and persists a manual section', async () => {
    await act(async () => root!.render(<WorkspaceFilm projectId="repo"><LiquidFilmSettings /></WorkspaceFilm>));
    expect(host.querySelector('.film-clock')).toBeNull();
    expect(localStorage.getItem(themePreferenceKey('repo'))).toBeNull();
    const radio = host.querySelector<SVGGElement>('[role="radio"]')!;
    actuate(() => radio.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(JSON.parse(localStorage.getItem(themePreferenceKey('repo'))!)).toEqual({ mode: 'locked', position: BUTTERFLY_WHEEL[0].position });
    expect([...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')]).toHaveLength(0);
    expect((host.firstElementChild as HTMLElement).getAttribute('data-lunar-mode')).toBe('locked');
  });

  it('keeps reduced transparency readable and renders the shared material and transparent optical profile', async () => {
    const reduced = { ...hosted, reduced: true };
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo" hostFilm={reduced} onHostFilmChange={() => undefined}>
        <LiquidFilmSettings />
      </WorkspaceFilm>,
    ));
    expect(host.firstElementChild?.getAttribute('data-reduce-transparency')).toBe('true');
    expect(host.querySelector('.film-note')?.textContent).toContain('Optics off');
    expect(host.querySelector('input[aria-label="Transmission"]')).toBeNull();
    const normal = filmTokens(defaultFilm, hostedTheme) as Record<string, string>;
    const optical = filmTokens({ ...defaultFilm, optical: true }, hostedTheme) as Record<string, string>;
    expect(normal['--film-inspector-filter']).toBe('blur(3.00px) saturate(112%)');
    expect(optical['--film-inspector-filter']).toBe('saturate(112%)');
    expect(optical['--film-chat-fill']).not.toBe(normal['--film-chat-fill']);
    const transparent = themeTokens(hostedTheme, undefined, { ...defaultFilm, optical: true }) as Record<string, string>;
    expect(transparent['--app-surface-base']).toBe('transparent');
    expect(transparent['--app-graph-paper']).toBe('transparent');
    expect(transparent['--app-paper-wash']).toBe('none');
    expect(transparent['--app-workspace-background']).not.toContain('rgb(23 23 31');
    expect(validFilm({ transmission: 999, optical: true, atmosphereIntensity: 101 })).toMatchObject({ transmission: 90, optical: true, atmosphereIntensity: 100 });
    expect(validTheme({ mode: 'locked', position: 1.25 })).toEqual({ mode: 'locked', position: 0.25 });
    expect(validTheme(null)).toEqual(defaultTheme);
  });

  it('gates the existing activity sweep on the host activity attribute', async () => {
    const surface = (activity: 'idle' | 'running') => (
      <WorkspaceFilm projectId="repo" activity={activity}><LiquidFilmSettings /></WorkspaceFilm>
    );
    await act(async () => root!.render(surface('running')));
    expect(host.firstElementChild?.getAttribute('data-agent-activity')).toBe('running');
    expect(host.firstElementChild?.hasAttribute('data-film-edge')).toBe(true);
    await act(async () => root!.render(surface('idle')));
    expect(host.firstElementChild?.getAttribute('data-agent-activity')).toBe('idle');
  });
});

function actuate(action: () => void): void {
  act(action);
}

// @vitest-environment jsdom
// Entity: Application Shell
// Relationship: Verifies the palette donut, linked opposite pair, host callbacks and shared film optics inside CodeForest Settings.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiquidFilmSettings, WorkspaceFilm } from './LiquidFilmSettings';
import {
  BUTTERFLY_WHEEL, defaultFilm, defaultTheme, filmPreferenceKey, filmTokens, themePreferenceKey,
  themeTokens, validFilm, validTheme, type Film, type Theme,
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
const hostedTheme: Theme = { dominant: '#8a5ccf', secondary: '#c9b37a' };

describe('hosted Liquid Film controls', () => {
  it('renders the supplied 16-colour donut and links every selection to its mathematical opposite', async () => {
    const change = vi.fn();
    const changeTheme = vi.fn();
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo" hostFilm={hosted} hostTheme={hostedTheme}
        hostFilmSaved hostThemeSaved onHostFilmChange={change} onHostThemeChange={changeTheme}>
        <LiquidFilmSettings />
      </WorkspaceFilm>,
    ));
    expect(host.querySelector('select')).toBeNull();
    const radios = [...host.querySelectorAll<SVGPathElement>('[role="radio"]')];
    expect(radios).toHaveLength(16);
    expect(radios.map(node => node.getAttribute('fill'))).toEqual(BUTTERFLY_WHEEL.map(colour => colour.color));
    expect(radios.find(node => node.getAttribute('aria-checked') === 'true')?.getAttribute('aria-label'))
      .toBe('Violet + Sand Gold');
    expect(radios.find(node => node.getAttribute('data-state') === 'secondary')?.getAttribute('fill'))
      .toBe('#c9b37a');

    actuate(() => radios[2].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(changeTheme).toHaveBeenLastCalledWith({ dominant: '#4b3fa7', secondary: '#e9c67b' });
    actuate(() => radios[10].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(changeTheme).toHaveBeenLastCalledWith({ dominant: '#e9c67b', secondary: '#4b3fa7' });
    expect(change).not.toHaveBeenCalled();
  });

  it('keeps host film and theme authoritative and calls both callbacks', async () => {
    const change = vi.fn();
    const changeTheme = vi.fn();
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo" hostFilm={hosted} hostTheme={hostedTheme}
        hostFilmSaved hostThemeSaved onHostFilmChange={change} onHostThemeChange={changeTheme}>
        <LiquidFilmSettings />
      </WorkspaceFilm>,
    ));
    const inputs = host.querySelectorAll<HTMLInputElement>('.film-range input');
    expect(inputs).toHaveLength(4);
    actuate(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[0], '61');
      inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ transmission: 61 }));
    const reset = [...host.querySelectorAll<HTMLButtonElement>('.film-options button')]
      .find(button => button.textContent === 'Reset')!;
    actuate(() => reset.click());
    expect(change).toHaveBeenLastCalledWith(null);
    expect(changeTheme).toHaveBeenLastCalledWith(null);
  });

  it('keeps reduced transparency a readable, non-blur mode', async () => {
    const reduced = { ...hosted, reduced: true };
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo" hostFilm={reduced} onHostFilmChange={() => undefined}>
        <LiquidFilmSettings />
      </WorkspaceFilm>,
    ));
    expect(host.firstElementChild?.getAttribute('data-reduce-transparency')).toBe('true');
    expect(host.querySelector('.film-note')?.textContent).toContain('Optics off');
    expect(host.querySelector('input[aria-label="Transmission"]')).toBeNull();
  });

  it('uses shared defaults, material categories and a restrained derived atmosphere', () => {
    const tokens = filmTokens(defaultFilm, defaultTheme) as Record<string, string>;
    expect(tokens['--film-inspector-filter']).toBe('blur(3.00px) saturate(112%)');
    expect(tokens['--film-chat-thickness']).toBe('1.35px');
    expect(tokens['--film-canvas-filter']).toBe('blur(2.10px) saturate(112%)');
    expect(tokens['--film-navigation-filter']).toBe('blur(2.55px) saturate(112%)');
    expect(tokens['--film-inspector-fill']).not.toBe(tokens['--film-chat-fill']);
    expect(tokens['--film-graph-fill']).toMatch(/^rgb\(/);
    expect(tokens['--film-graph-softness']).toBe('0.22px');
    const custom = filmTokens(defaultFilm, defaultTheme, { chat: 0.5 }) as Record<string, string>;
    expect(custom['--film-chat-filter']).toBe('blur(1.50px) saturate(112%)');
    expect(validFilm({ preset: '__proto__', tint: 'url(https://bad.invalid)', blur: Infinity })).toEqual(defaultFilm);
    expect(validFilm({ transmission: 999, density: -12, reflection: 900 }))
      .toMatchObject({ transmission: 90, density: 0, reflection: 100 });
    const defaultTokens = themeTokens(defaultTheme) as Record<string, string>;
    const customTokens = themeTokens(hostedTheme) as Record<string, string>;
    expect(defaultTokens['--app-accent-primary']).toBe(defaultTheme.dominant);
    expect(defaultTokens['--app-accent-secondary']).toBe(defaultTheme.secondary);
    expect(defaultTokens['--app-grid-rgb']).toMatch(/^\d+ \d+ \d+$/);
    expect(customTokens['--app-surface-base']).not.toBe(defaultTokens['--app-surface-base']);
    expect(validTheme({ primary: '#ABCDEF', secondary: '#123456', background: '#ffffff' }))
      .toEqual({ dominant: '#abcdef', secondary: '#123456' });
  });

  it('keeps the initial Sea + Sun pair until the user selects a wheel pair and persists it per Project', async () => {
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo"><LiquidFilmSettings /></WorkspaceFilm>,
    ));
    expect(host.querySelector('.butterfly-wheel-readout')?.textContent).toContain('Sea');
    expect(host.querySelector('.butterfly-wheel-readout')?.textContent).toContain('Sun');
    const teal = [...host.querySelectorAll<SVGPathElement>('[role="radio"]')]
      .find(node => node.getAttribute('aria-label') === 'Teal + Hazelnut')!;
    actuate(() => teal.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(JSON.parse(localStorage.getItem(themePreferenceKey('repo'))!)).toEqual({
      dominant: '#2e8b8b', secondary: '#5e4a32',
    });
    expect((host.firstElementChild as HTMLElement).style.getPropertyValue('--app-accent-primary')).toBe('#2e8b8b');
    expect((host.firstElementChild as HTMLElement).style.getPropertyValue('--app-surface-base'))
      .not.toBe((themeTokens(defaultTheme) as Record<string, string>)['--app-surface-base']);
  });

  it('stops the ambient edge animation when activity leaves running', async () => {
    const surface = (activity: 'idle' | 'running') => (
      <WorkspaceFilm projectId="repo" activity={activity}><LiquidFilmSettings /></WorkspaceFilm>
    );
    await act(async () => root!.render(surface('running')));
    const rootElement = host.firstElementChild as HTMLElement;
    expect(rootElement.getAttribute('data-agent-activity')).toBe('running');
    expect(rootElement.hasAttribute('data-film-edge')).toBe(true);
    await act(async () => root!.render(surface('idle')));
    expect(host.firstElementChild?.getAttribute('data-agent-activity')).toBe('idle');
    expect(host.firstElementChild?.getAttribute('data-liquid-film')).toBe('');
  });
});

function actuate(action: () => void): void {
  act(action);
}

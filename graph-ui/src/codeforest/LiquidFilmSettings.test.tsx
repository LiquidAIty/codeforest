// @vitest-environment jsdom
// Entity: Application Shell
// Relationship: Verifies the swatch-only film controls and host appearance wiring used inside LiquidAIty.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiquidFilmSettings, WorkspaceFilm } from './LiquidFilmSettings';
import { approvedGlass, filmTokens, type Film } from './liquidFilm';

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
  vi.unstubAllGlobals();
});

const hosted: Film = { ...approvedGlass, preset: 'aqua', graph: false, reduced: false };

describe('hosted Liquid Film controls', () => {
  it('renders direct swatches instead of a select and applies host opt-ins through the callback', async () => {
    const change = vi.fn();
    await act(async () => root!.render(
      <WorkspaceFilm projectId="repo" hostFilm={hosted} hostFilmSaved hostFilmTemporary={false} onHostFilmChange={change}>
        <LiquidFilmSettings />
      </WorkspaceFilm>,
    ));
    expect(host.querySelector('select')).toBeNull();
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('.film-preset')];
    expect(buttons).toHaveLength(8);
    expect(buttons.find(button => button.textContent === 'Aqua Film')?.getAttribute('aria-pressed')).toBe('true');

    actuate(() => buttons.find(button => button.textContent === 'Black Film')!.click());
    expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ preset: 'black' }));
    const graphToggle = [...host.querySelectorAll('label')]
      .find(label => label.textContent?.includes('Apply to graph'))?.querySelector('input');
    expect(graphToggle).toBeTruthy();
    actuate(() => graphToggle!.click());
    expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ graph: true }));
    actuate(() => host.querySelector<HTMLButtonElement>('.film-options button')!.click());
    expect(change).toHaveBeenLastCalledWith(null);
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

  it('leaves approved host materials to the original fallback tokens while keeping graph tint tokens', () => {
    const tokens = filmTokens(approvedGlass) as Record<string, string>;
    expect(tokens['--film-main-fill']).toBeUndefined();
    expect(tokens['--film-inspector-filter']).toBeUndefined();
    expect(tokens['--film-graph-fill']).toMatch(/^rgb\(/);
  });
});

function actuate(action: () => void): void {
  act(action);
}

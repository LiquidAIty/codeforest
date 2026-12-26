// @vitest-environment jsdom
// Entity: Application Shell
// Relationship: Verifies outside-click, inside-click and Escape dismissal for the floating Inspector.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import RightGlassDrawer from './RightGlassDrawer';

let root: Root | null = null;
let host: HTMLDivElement;
let outside: HTMLButtonElement;

function render(onClose: () => void) {
  host = document.createElement('div');
  host.setAttribute('data-inspector-canvas', '');
  document.body.append(host);
  outside = document.createElement('button');
  outside.textContent = 'Outside';
  document.body.append(outside);
  root = createRoot(host);
  return act(async () => root!.render(
    <RightGlassDrawer isOpen title="Inspector" dataTestId="inspector" onClose={onClose}>
      <button type="button">Inside</button>
    </RightGlassDrawer>,
  ));
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(() => {
  if (root) { act(() => root!.unmount()); root = null; }
  host?.remove();
  outside?.remove();
  vi.unstubAllGlobals();
});

describe('floating Inspector dismissal', () => {
  it('closes on a click outside and keeps an inside click open', async () => {
    const onClose = vi.fn();
    await render(onClose);
    host.querySelector<HTMLButtonElement>('aside button')!.click();
    expect(onClose).not.toHaveBeenCalled();
    outside.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape from inside or outside the Inspector', async () => {
    const onClose = vi.fn();
    await render(onClose);
    host.querySelector<HTMLButtonElement>('aside button')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('stays open when the pointer leaves the Inspector', async () => {
    const onClose = vi.fn();
    await render(onClose);
    const panel = host.querySelector('aside')!;
    panel.dispatchEvent(new MouseEvent('mouseleave'));
    panel.dispatchEvent(new Event('pointerleave'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves graph-canvas clicks to the graph so a node pick can switch selection without immediate dismissal', async () => {
    const onClose = vi.fn();
    await render(onClose);
    const canvas = document.createElement('canvas');
    host.append(canvas);
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
  });
});

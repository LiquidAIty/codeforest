// @vitest-environment jsdom
// Entity: Source Editing
// Relationship: Verifies repository text renders inside a compact Inspector editor, never as a modal dialog.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RepositoryEditor from './RepositoryEditor';
import type { Context } from './editorSupport';

vi.mock('./editorSupport', () => ({
  intelligence: vi.fn(),
  language: vi.fn(),
  monaco: vi.fn(),
  post: vi.fn(),
  readFile: vi.fn(),
}));

const ctx = { buffers: new Map() } as unknown as Context;

describe('RepositoryEditor surface', () => {
  it('renders inline as the Inspector editor, not a dialog', () => {
    const html = renderToStaticMarkup(
      <RepositoryEditor ctx={ctx} file="src/example.py" onReturn={() => undefined} />,
    );
    expect(html).toContain('<section');
    expect(html).not.toContain('<dialog');
    expect(html).not.toContain('cf-full-editor');
    expect(html).toContain('cf-inspector-editor');
    expect(html).toContain('Return to Graph');
  });

  it('marks the authored code surface when the Inspector expands to its canvas', () => {
    const html = renderToStaticMarkup(
      <RepositoryEditor ctx={ctx} file="src/example.ts" wide onReturn={() => undefined} />,
    );
    expect(html).toContain('cf-inspector-editor cf-editor is-wide');
    expect(html).not.toContain('<dialog');
  });

  it('keeps Source chrome quiet and moves verbose editor guidance out of the visible flow', () => {
    const html = renderToStaticMarkup(
      <RepositoryEditor ctx={ctx} file="src/example.ts" readOnly onReturn={() => undefined} />,
    );
    expect(html).toContain('class="cf-editor-title" title="src/example.ts">example.ts</span>');
    expect(html).toContain('class="cf-editor-state"');
    expect(html).toContain('>Read-only<');
    expect(html).toContain('aria-label="Editor actions"');
    expect(html).toContain('<summary aria-label="Editor actions" title="Editor actions">⋯</summary>');
    expect(html).toContain('<details class="cf-editor-menu">');
    expect(html).not.toContain('class="cf-amber" role="status"');
    expect(html).not.toContain('<p role="alert" class="dg-error">');
  });

  it('offers Edit on the read-only code surface when the current file is editable', () => {
    const editable = renderToStaticMarkup(
      <RepositoryEditor ctx={ctx} file="src/example.ts" readOnly onEdit={() => undefined} onReturn={() => undefined} />,
    );
    expect(editable).toContain('class="cf-editor-edit"');
    expect(editable).toContain('title="Edit this file">Edit</button>');

    const source = renderToStaticMarkup(
      <RepositoryEditor ctx={ctx} file="src/example.ts" readOnly onReturn={() => undefined} />,
    );
    expect(source).not.toContain('class="cf-editor-edit"');
  });
});

// Entity: CodeGraph
// Relationship: Defines the feature summary contract consumed by the Inspector and its standalone summary component.
// Entity view: the selected Entity's actual Code, Narrative Relationships, documents,
// Skills, tests and CodeGraph structural dependencies. A feature-level document excerpt is shown
// only when such a source exists; file-level Relationships never substitute for it.
import { useEffect, useState } from 'react';
import { apiGet, enc } from './api';
import WorkspaceLayout from './WorkspaceLayout';

export type EntityStructural = {
  project: string;
  error?: string;
  edges: Array<{ source: string; target: string; calls: number; imports: number; kind: string; count: number }>;
  metrics?: Record<string, {
    incoming: number; outgoing: number; uniqueNeighbours: number; centrality: number; lines: number;
    normalized: { incoming: number; outgoing: number; centrality: number; lines: number };
    mass: number;
  }>;
};

export type EntityViewData = {
  found: boolean;
  entity: string;
  repo?: string;
  purpose: { text: string; source: string; line?: number } | null;
  fileRelationships: Array<{ file: string; relationship: string }>;
  architecturalConstraints: string[];
  existingTestTitles: string[];
  dependencies: Array<{ entity: string; mentions: number }>;
  structural?: EntityStructural;
  verification: { tests: string[]; runner: string; runners?: string[]; script: string; command: string };
  documents: Array<{ file: string; kind: 'doc' | 'skill'; lines?: number[]; source?: string }>;
  gaps: string[];
};

function fileBase(file: string): string {
  const parts = file.split('/');
  return parts[parts.length - 1] || file;
}

function SourceLink({ file, label, onOpenFile }: { file: string; label?: string; onOpenFile: (file: string) => void }) {
  return <button type="button" className="dg-file-link" onClick={() => onOpenFile(file)} title={`Open ${file}`}>{label || file}</button>;
}

export default function SpecView({
  selected, entity, onChooseEntity, onOpenFile,
}: {
  selected: string[];
  entity: string | null;
  onChooseEntity: (name: string) => void;
  onOpenFile: (file: string) => void;
}) {
  const [spec, setSpec] = useState<EntityViewData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const active = entity && selected.includes(entity) ? entity : selected[0] || null;

  useEffect(() => {
    if (!active) { setSpec(null); return; }
    let live = true;
    setLoading(true); setError('');
    apiGet<EntityViewData>(`/api/codeforest/mini-spec?entity=${enc(active)}`)
      .then(value => { if (live) setSpec(value); })
      .catch(reason => { if (live) { setSpec(null); setError(String((reason as Error)?.message || reason)); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [active]);

  const selector = <>
    <h3 className="dg-list-heading">Entities<span>{selected.length}</span></h3>
    <div className="dg-docs-scroll">
      <ul className="dg-doc-list">
        {selected.map(name => <li key={name}>
          <button type="button" className={`dg-doc-row ${active === name ? 'is-selected' : ''}`} onClick={() => onChooseEntity(name)} title={name}>
            <span className="dg-doc-glyph" aria-hidden="true">◆</span>
            <span className="dg-doc-name">{name}</span>
          </button>
        </li>)}
      </ul>
    </div>
  </>;

  if (!selected.length) return <WorkspaceLayout
    className="dg-spec"
    contentClassName="dg-docs-reader"
    contentLabel="Entity"
    sideClassName="dg-docs-list"
    sideLabel="Selected Entities"
    side={selector}
  >
    <div className="dg-empty"><span className="dg-empty-glyph" aria-hidden="true">▤</span><span>Select an Entity in the graph</span></div>
  </WorkspaceLayout>;

  const markdownDocs = spec?.documents.filter(doc => doc.kind === 'doc') || [];
  const skillDocs = spec?.documents.filter(doc => doc.kind === 'skill') || [];
  const codeFiles = [...new Set(spec?.fileRelationships.map(item => item.file) || [])];
  const structuralEdges = [...(spec?.structural?.edges || [])].sort((a, b) => b.count - a.count || a.source.localeCompare(b.source) || a.target.localeCompare(b.target));

  return <WorkspaceLayout
    className="dg-spec"
    contentClassName="dg-docs-reader"
    contentLabel="Entity"
    sideClassName="dg-docs-list"
    sideLabel="Selected Entities"
    side={selector}
  >
    {error && <p className="dg-error" role="alert">{error}</p>}
    {loading && !spec && <p className="dg-note">Loading…</p>}
    {spec && !spec.found && <div className="dg-empty"><span>No such Entity: {spec.entity}</span></div>}
    {spec?.found && <div className="dg-spec-scroll">
      <header className="dg-spec-head">
        <span className="dg-spec-kicker">Entity</span>
        <h1>{spec.entity}</h1>
        {spec.gaps.length > 0 && <ul className="dg-gaps">{spec.gaps.map(gap => <li key={gap}>{gap}</li>)}</ul>}
      </header>

      <section className="dg-spec-section">
        <h2>Knowledge</h2>
        {spec.purpose ? <>
          <p>{spec.purpose.text}</p>
          <SourceLink file={spec.purpose.source} label={`${spec.purpose.source}${spec.purpose.line ? `:${spec.purpose.line}` : ''}`} onOpenFile={onOpenFile} />
        </> : <p className="dg-missing">No feature specification found for this Entity.</p>}
      </section>

      <section className="dg-spec-section">
        <h2>Code</h2>
        {codeFiles.length === 0 ? <p className="dg-missing">No annotated Code for this Entity.</p> : <ul className="dg-spec-list dg-spec-paths">
          {codeFiles.map(file => <li key={file}><SourceLink file={file} onOpenFile={onOpenFile} /></li>)}
        </ul>}
      </section>

      <section className="dg-spec-section">
        <h2>Relationships</h2>
        {spec.fileRelationships.length === 0 ? <p className="dg-missing">No file-level Relationship annotation for this Entity.</p> : <ul className="dg-spec-list">
          {spec.fileRelationships.map(item => <li key={`${item.file}:${item.relationship}`}>
            <SourceLink file={item.file} onOpenFile={onOpenFile} />
            <p>{item.relationship}</p>
          </li>)}
        </ul>}
      </section>

      <section className="dg-spec-section">
        <h2>Markdown</h2>
        {markdownDocs.length === 0 ? <p className="dg-missing">No Markdown document mentions this Entity.</p> : <ul className="dg-spec-list">
          {markdownDocs.map(doc => <li key={doc.file}>
            <SourceLink file={doc.file} onOpenFile={onOpenFile} />
            <span className="dg-spec-kind">Markdown</span>
            {doc.lines?.length ? <p className="dg-spec-doclines">Mentioned on lines {doc.lines.slice(0, 6).join(', ')}</p> : null}
          </li>)}
        </ul>}
      </section>

      <section className="dg-spec-section">
        <h2>Skills</h2>
        {skillDocs.length === 0 ? <p className="dg-missing">No Skill mentions this Entity.</p> : <ul className="dg-spec-list">
          {skillDocs.map(doc => <li key={doc.file}>
            <SourceLink file={doc.file} onOpenFile={onOpenFile} />
            <span className="dg-spec-kind">Skill</span>
          </li>)}
        </ul>}
      </section>

      <section className="dg-spec-section">
        <h2>Tests</h2>
        {spec.verification.tests.length === 0 ? <p className="dg-missing">No associated automated test.</p> : <ul className="dg-spec-list">
          {spec.verification.tests.map(file => <li key={file}><SourceLink file={file} onOpenFile={onOpenFile} /></li>)}
        </ul>}
        <p className="dg-spec-runner">Existing runners: <code>{spec.verification.runners?.length ? spec.verification.runners.join(' · ') : spec.verification.command || 'none'}</code></p>
      </section>

      <section className="dg-spec-section">
        <h2>Structural dependencies</h2>
      <p className="dg-spec-help">Actual Code Based Memory {spec.structural?.project || 'repository'} CALLS and IMPORTS records for the Entity's annotated Code.</p>
        {spec.structural?.error ? <p className="dg-error">{spec.structural.error}</p> : null}
        {structuralEdges.length === 0 ? <p className="dg-missing">No structural dependency found between the Entity's annotated Code files.</p> : <ul className="dg-spec-list">
          {structuralEdges.map(edge => <li key={`${edge.source}->${edge.target}`} title={`${edge.source} → ${edge.target}`}>
            <div className="dg-structural-edge">
              <SourceLink file={edge.source} label={fileBase(edge.source)} onOpenFile={onOpenFile} />
              <span aria-hidden="true">→</span>
              <SourceLink file={edge.target} label={fileBase(edge.target)} onOpenFile={onOpenFile} />
            </div>
            <p>{edge.calls} calls · {edge.imports} imports</p>
          </li>)}
        </ul>}
      </section>

      {spec.architecturalConstraints.length > 0 && <section className="dg-spec-section">
        <h2>Documented constraints</h2>
        <ul className="dg-spec-list">
          {spec.architecturalConstraints.map(text => <li key={text}><p>{text}</p></li>)}
        </ul>
      </section>}
    </div>}
  </WorkspaceLayout>;
}

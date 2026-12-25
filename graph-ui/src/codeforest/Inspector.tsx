// Entity: CodeGraph
// Relationship: Explains the selected object and connects its Entity, implementation, relationship and test records to real graph nodes.
// Entity: Change Review
// Relationship: Loads the selected file's working diff when its Git stamp changes.
// Collapsible Inspector: shows the selected Entity, Code file, narrative Relationship,
// existing tests, Markdown Document, skill, or graph edge from the loaded working set.
import { useEffect, useMemo, useState } from 'react';
import { apiGet, enc, type EntityBundle, type GitDiff, type GitStatus } from './api';
import { DiffLines } from './ChangesView';
import { baseName, docNodeId, fileNodeId, parentDir, testNodeId, type CodeForest, type GraphLink, type GraphNode } from './graphModel';
import type { EntityViewData } from './SpecView';
import { VERIFICATION_LABEL, type VerificationItem, type VerificationState } from './verification';

const KIND_TITLE: Record<GraphNode['kind'], string> = {
  entity: 'Entity', file: 'Code', test: 'Test', doc: 'Document', skill: 'Skill',
};

export default function Inspector({
  indexPending, bundle, graph, node, link, verification, gitStatus, onSelectNode, onSelectEntity,
}: {
  indexPending?:boolean;
  bundle: EntityBundle | null;
  graph: CodeForest | null;
  node: GraphNode | null;
  link: GraphLink | null;
  verification?: { status: VerificationState; tests: VerificationItem[] } | null;
  gitStatus?: GitStatus | null;
  onSelectNode: (id: string) => void;
  onSelectEntity: (name: string) => void;
}) {
  const [connectionLimit,setConnectionLimit]=useState(12);
  const [entitySummary, setEntitySummary] = useState<EntityViewData | null>(null);
  const [entitySummaryError, setEntitySummaryError] = useState('');
  const [diff, setDiff] = useState<GitDiff | null>(null);
  const [diffError, setDiffError] = useState('');

  const nodeById = useMemo(() => new Map((graph?.nodes || []).map(item => [item.id, item])), [graph]);
  const entityDetail = node?.kind === 'entity' && bundle ? bundle.entities.find(item => item.name === node.name) : undefined;
  const file = node?.file || '';
  const changeEntry = node?.file ? gitStatus?.entries.find(entry => entry.path === node.file) : undefined;
  const changeKey = changeEntry ? `${changeEntry.path}:${changeEntry.code}:${changeEntry.stamp || ''}` : '';


  useEffect(() => {
    setEntitySummary(null); setEntitySummaryError('');
    if (!node || node.kind !== 'entity') return undefined;
    let live = true;
    apiGet<EntityViewData>(`/api/codeforest/mini-spec?entity=${enc(node.name)}&structural=0`).then(value => {
      if (live) setEntitySummary(value);
    }).catch(error => {
      if (live) setEntitySummaryError(String((error as Error)?.message || error));
    });
    return () => { live = false; };
  }, [node?.id, node?.kind, node?.name]);

  useEffect(() => {
    setDiff(null); setDiffError('');
    if (!node?.file || !changeEntry) return undefined;
    let live = true;
    apiGet<GitDiff>(`/api/codeforest/git/diff?path=${enc(node.file)}`).then(value => {
      if (live) setDiff(value);
    }).catch(error => {
      if (live) setDiffError(String((error as Error)?.message || error));
    });
    return () => { live = false; };
    // The change key carries the content stamp, not the polling identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node?.id, node?.file, changeKey]);

  const structuralConnections = useMemo(() => {
    if (!node || !node.file || !graph) return [];
    return graph.links
      .filter(link => (link.source === node.id || link.target === node.id))
      .map(link => ({
        node: nodeById.get(link.source === node.id ? link.target : link.source),
        incoming: link.target === node.id,
        label: link.hover_label,
      }))
      .filter((connection): connection is { node: GraphNode; incoming: boolean; label: string } => Boolean(connection.node))
      .sort((a, b) => a.node.name.localeCompare(b.node.name));
  }, [graph, node, nodeById]);

  const linkNodes = link ? [nodeById.get(link.source), nodeById.get(link.target)].filter(Boolean) as GraphNode[] : [];

  return <div className="dg-inspector-content" data-testid="codeforest-inspector">
      {(node || link) && <header className="dg-inspector-head">
        <span className="dg-inspector-kind">{link && !node ? 'Relationship' : node ? KIND_TITLE[node.kind] : ''}</span>

      </header>}
      {!node && !link && <p className="dg-inspector-empty">Select a node or relationship.</p>}

      {verification && <section className="dg-inspector-section dg-verification">
        <h3>Verification</h3>
        <p className={`dg-verification-status is-${verification.status}`}>{VERIFICATION_LABEL[verification.status]}</p>
        {verification.tests.length === 0
          ? <p className="dg-inspector-note">{verification.status === 'running' ? 'Waiting for individual test results…' : 'No individual test result was reported for this node.'}</p>
          : <ul className="dg-verification-tests">
            {verification.tests.map((test, index) => <li key={`${test.file || ''}:${test.fullName || test.name}:${index}`} className={`is-${test.status}`}>
              <span className="dg-verification-badge">{test.status === 'passed' ? 'PASS' : test.status === 'failed' ? 'FAIL' : 'SKIP'}</span>
              <div>
                <span className="dg-verification-name">{test.fullName || test.name}</span>
                {test.file && <button type="button" className="dg-verification-source" title="Open test source reference"
                  onClick={() => onSelectNode(testNodeId(test.file!))}>{test.file}</button>}
                {test.message && <pre className="dg-verification-message">{test.message}</pre>}
              </div>
            </li>)}
          </ul>}
      </section>}

      {node?.kind === 'entity' && entityDetail && <>
        <h2 className="dg-inspector-title">{node.name}</h2>

        {entityDetail.description&&<p className="dg-relationship-text">{entityDetail.description}</p>}
        {!entityDetail.code.length && !!entityDetail.tests.length&&<small>Only tests are directly tagged.</small>}
        <div className="dg-inspector-counts">
          <span><b>{entityDetail.code.length}</b> code</span>
          <span><b>{entityDetail.tests.length}</b> tests</span>
          <span><b>{entityDetail.docs.filter(doc => doc.kind !== 'skill').length}</b> docs</span>
          <span><b>{entityDetail.docs.filter(doc => doc.kind === 'skill').length}</b> skills</span>
        </div>
        {entitySummary?.purpose && <section className="dg-inspector-section">
          <h3>Explanation</h3>
          <p className="dg-relationship-text">{entitySummary.purpose.text}</p>
          <button type="button" className="dg-entity-file" onClick={() => onSelectNode(fileNodeId(entitySummary.purpose!.source))}>
            <span className="dg-entity-file-name">{baseName(entitySummary.purpose.source)}</span>
            <span className="dg-entity-file-dir">{parentDir(entitySummary.purpose.source)}{entitySummary.purpose.line ? `:${entitySummary.purpose.line}` : ''}</span>
          </button>
        </section>}
        {entitySummary && !entitySummary.purpose && <p className="dg-inspector-note">No feature-level Markdown explanation found.</p>}
        {entitySummaryError && <p className="dg-inspector-error" role="alert">{entitySummaryError}</p>}
        <details className="dg-inspector-section">
          <summary className="dg-inspector-summary">Implementation<span>{entityDetail.code.length}</span></summary>
          {entityDetail.code.length === 0 && <p className="dg-inspector-note">No annotated code.</p>}
          <ul className="dg-inspector-list">
            {entityDetail.code.map(item => <li key={item.file}>
              <button type="button" className="dg-entity-file" onClick={() => onSelectNode(fileNodeId(item.file))}>
                <span className="dg-entity-file-name">{baseName(item.file)}</span>
                <span className="dg-entity-file-dir">{parentDir(item.file)}</span>
                <span className="dg-relationship-text">{item.relationship}</span>
              </button>
            </li>)}
          </ul>
        </details>
        <details className="dg-inspector-section">
          <summary className="dg-inspector-summary">Tests<span>{entityDetail.tests.length}</span></summary>
          {entityDetail.tests.length === 0 && <p className="dg-inspector-note">No associated tests.</p>}
          <ul className="dg-inspector-list">
            {entityDetail.tests.map(test => <li key={test.file}>
              <button type="button" className="dg-entity-file" onClick={() => onSelectNode(testNodeId(test.file))}>
                <span className="dg-entity-file-name">{baseName(test.file)}</span>
                <span className="dg-entity-file-dir">{parentDir(test.file)}</span>
              </button>
            </li>)}
          </ul>
        </details>
        <details className="dg-inspector-section">
          <summary className="dg-inspector-summary">Documents &amp; skills<span>{entityDetail.docs.length}</span></summary>
          {entityDetail.docs.length === 0 && <p className="dg-inspector-note">No Markdown mentions.</p>}
          {(['doc', 'skill'] as const).map(kind => {
            const docs = entityDetail.docs.filter(item => (item.kind === 'skill' ? 'skill' : 'doc') === kind);
            if (!docs.length) return null;
            return <div key={kind} className="dg-inspector-docgroup">
              <h4>{kind === 'skill' ? 'Skills' : 'Markdown'}</h4>
              <ul className="dg-inspector-list">
                {docs.map(doc => <li key={doc.file}>
                  <button type="button" className="dg-entity-file" onClick={() => onSelectNode(docNodeId(doc.file))}>
                    <span className="dg-entity-file-name">{baseName(doc.file)}</span>
                    <span className="dg-entity-file-dir">{parentDir(doc.file)}</span>
                    {doc.lines?.length ? <span className="dg-mention">line {doc.lines.slice(0, 4).join(', ')}{(doc.count || 0) > 4 ? '…' : ''}</span> : null}
                  </button>
                </li>)}
              </ul>
            </div>;
          })}
        </details>
      </>}

      {node && node.kind !== 'entity' && <>
        <h2 className="dg-inspector-title">{baseName(file)}</h2>
        {parentDir(file)&&<code className="dg-inspector-path">{parentDir(file)}</code>}
        <p className="dg-note">{node.fileType} · {node.curated?'Code Graph':'Repository'} · {node.indexed?'Code Based Memory indexed':indexPending?'Reading Code Based Memory…':'No Code Based Memory record'}</p>
        {node.entities?.length && !node.relationships?.length ? <div className="dg-inspector-entities">
          {node.entities.map(name => <button type="button" key={name} className="dg-chip" onClick={() => onSelectEntity(name)}>{name}</button>)}
        </div> : null}
        {node.relationships?.length ? <section className="dg-inspector-section">
            <h3>Relationships</h3>
          <ul className="dg-inspector-relations">
            {node.relationships.map(relation => <li key={`${relation.entity}:${relation.relationship}`}>
              <button type="button" className="dg-chip" onClick={() => onSelectEntity(relation.entity)}>{relation.entity}</button>
              <p className="dg-relationship-text">{relation.relationship}</p>
            </li>)}
          </ul>
        </section> : (node.relationship ? <p className="dg-relationship-text dg-inspector-standalone">{node.relationship}</p> : null)}
        {node.kind==='file'&&bundle?.tests.some(t=>t.linkedFiles?.includes(file))&&<section className="dg-inspector-section">
          <h3>Related tests</h3>
          {bundle.tests.filter(t=>t.linkedFiles?.includes(file)).map(t=><button key={t.file} className="dg-inline-button cf-path" onClick={()=>onSelectNode(testNodeId(t.file))}>{t.file}</button>)}
        </section>}
        {node.kind === 'test' && (node.linkedFiles?.length || 0) > 0 && <section className="dg-inspector-section">
          <h3>Linked files</h3>
          <ul className="dg-inspector-list">
            {node.linkedFiles!.map(linked => <li key={linked}>
              <button type="button" className="dg-entity-file" onClick={() => onSelectNode(fileNodeId(linked))}>
                <span className="dg-entity-file-name">{baseName(linked)}</span>
                <span className="dg-entity-file-dir">{parentDir(linked)}</span>
              </button>
            </li>)}
          </ul>
        </section>}
        {node.lines?.length ? <p className="dg-inspector-note">Mentioned on lines {node.lines.join(', ')}{node.count && node.count > node.lines.length ? ` (+${node.count - node.lines.length} more)` : ''}</p> : null}

        {structuralConnections.length > 0 && <details className="dg-inspector-section" open={structuralConnections.length<=6}>
          <summary>Connections · {structuralConnections.length}</summary>
          <ul className="dg-inspector-list">
            {structuralConnections.slice(0, connectionLimit).map(connection => <li key={`${connection.node.id}:${connection.incoming}:${connection.label}`}>
              <button type="button" className="dg-entity-file" onClick={() => onSelectNode(connection.node.id)}>
                <span className="dg-entity-file-name">{connection.incoming ? '← ' : '→ '}{connection.node.name}</span>
                <span className="dg-entity-file-dir">{connection.label}</span>
              </button>
            </li>)}
          </ul>
          {structuralConnections.length > connectionLimit && <button className="dg-inline-button" onClick={()=>setConnectionLimit(n=>n+40)}>Show more · {structuralConnections.length-connectionLimit} remaining</button>}
        </details>}
        {changeEntry && <details open className="dg-inspector-section">
          <summary>Diff · {changeEntry.deleted?'Deleted':changeEntry.untracked?'New':changeEntry.from?'Renamed from '+changeEntry.from:changeEntry.staged?'Staged':'Modified'}</summary>
          {diffError && <p className="dg-error" role="alert">{diffError}</p>}
          {!diff && !diffError && <p className="dg-inspector-note">Loading diff…</p>}
          {diff && diff.diff ? <div className="dg-inspector-diff"><DiffLines diff={diff.diff} /></div> : null}
          {diff && !diff.diff && <p className="dg-inspector-note">No textual diff (untracked or unchanged content).</p>}
        </details>}

      </>}

      {link && !node && <>
        <h2 className="dg-inspector-title">{
          link.kind === 'structural' ? 'Structural relationship'
            : link.kind === 'code' ? 'Narrative relationship'
              : link.kind === 'test' || link.kind === 'covers' ? 'Test relationship'
                : link.kind === 'doc' || link.kind === 'skill' ? 'Knowledge relationship'
                  : 'Relationship'
        }</h2>
        <div className="dg-inspector-entities">
          {linkNodes.map(item => <button type="button" key={item.id} className="dg-chip" title={item.file || item.name}
            onClick={() => onSelectNode(item.id)}>{item.name}</button>)}
        </div>
        <section className="dg-inspector-section">
          <h3>{link.kind === 'structural' ? 'Structural evidence' : 'Relationship'}</h3>
          <p className="dg-relationship-text">{link.hover_label || link.relation || link.kind}</p>
          <p className="dg-note">{link.category} · normalized strength {(link.relationship_strength*100).toFixed(1)}%</p>
          {(link.evidence||[]).map((e,i)=><div key={i} className="dg-relationship-text">{e}</div>)}
          {link.kind === 'structural' && <p className="dg-inspector-note">
            {linkNodes.map(item => item.name).join(' → ') || `${link.source} → ${link.target}`}
          </p>}
        </section>
      </>}
    </div>;
}

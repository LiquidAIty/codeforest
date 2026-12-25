// Entity: Entity Wiki
// Relationship: Displays the Markdown catalog and resolved Entity links for callers of the original document browser.
// Documents & skills: the repository's existing Markdown with resolved Entity mentions.
import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { apiGet, enc, type DocCatalog, type DocCatalogEntry, type SourceFile } from './api';
import WorkspaceLayout from './WorkspaceLayout';

export default function DocsView({
  catalog, error, selectedFile, onSelectFile, onSelectEntity,
}: {
  catalog: DocCatalog | null;
  error: string;
  selectedFile: string | null;
  onSelectFile: (file: string) => void;
  onSelectEntity: (name: string) => void;
}) {
  const [filter, setFilter] = useState('');
  const [content, setContent] = useState<SourceFile | null>(null);
  const [contentError, setContentError] = useState('');
  const [loading, setLoading] = useState(false);

  const docs = useMemo(() => (catalog?.docs || []).filter(doc => !filter.trim() || doc.file.toLowerCase().includes(filter.trim().toLowerCase())), [catalog, filter]);
  const docList = docs.filter(doc => doc.kind === 'doc');
  const skillList = docs.filter(doc => doc.kind === 'skill');
  const selected = catalog?.docs.find(doc => doc.file === selectedFile) || null;

  useEffect(() => {
    if (!selectedFile) { setContent(null); setContentError(''); return; }
    let live = true;
    setLoading(true); setContentError('');
    apiGet<SourceFile>(`/api/codeforest/source?file=${enc(selectedFile)}&startLine=1&endLine=2000`)
      .then(file => { if (live) setContent(file); })
      .catch(reason => { if (live) { setContent(null); setContentError(String((reason as Error)?.message || reason)); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [selectedFile]);

  const row = (doc: DocCatalogEntry) => <li key={doc.file}>
    <button type="button" className={`dg-doc-row ${selectedFile === doc.file ? 'is-selected' : ''}`} onClick={() => onSelectFile(doc.file)} title={doc.file}>
      <span className="dg-doc-glyph" aria-hidden="true">{doc.kind === 'skill' ? '◈' : '▤'}</span>
      <span className="dg-doc-name">{doc.file.split('/').pop()}</span>
      <span className="dg-doc-count">{doc.entities.length || ''}</span>
    </button>
  </li>;

  return <WorkspaceLayout
    className="dg-docs"
    contentClassName="dg-docs-reader"
    contentLabel="Document"
    sideClassName="dg-docs-list"
    sideLabel="Documents and skills"
    side={<>
      <div className="dg-list-search">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.3" /></svg>
        <input aria-label="Filter documents" placeholder="Filter…" value={filter} onChange={event => setFilter(event.target.value)} />
      </div>
      <div className="dg-docs-scroll">
        {error && <p className="dg-error">{error}</p>}
        {!catalog && !error && <p className="dg-note">Loading…</p>}
        {docList.length > 0 && <><h3 className="dg-list-heading">Markdown<span>{docList.length}</span></h3><ul className="dg-doc-list">{docList.map(row)}</ul></>}
        {skillList.length > 0 && <><h3 className="dg-list-heading">Skills<span>{skillList.length}</span></h3><ul className="dg-doc-list">{skillList.map(row)}</ul></>}
        {catalog && docs.length === 0 && <p className="dg-note">No documents.</p>}
      </div>
    </>}
  >
    {!selectedFile && <div className="dg-empty"><span className="dg-empty-glyph" aria-hidden="true">▤</span><span>Select a document or skill</span></div>}
    {selectedFile && <>
      <header className="dg-doc-head">
        <code>{selectedFile}</code>
        {selected && selected.entities.length > 0 && <div className="dg-chip-list">
          {selected.entities.map(name => <button type="button" key={name} className="dg-chip" onClick={() => onSelectEntity(name)}>{name}</button>)}
        </div>}
      </header>
      <div className="dg-doc-scroll">
        {loading && <p className="dg-note">Loading…</p>}
        {contentError && <p className="dg-error" role="alert">{contentError}</p>}
        {content && !loading && <article className="dg-md">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
            a: ({ children, ...props }) => <a {...props} target="_blank" rel="noreferrer">{children}</a>,
          }}>{content.content}</ReactMarkdown>
          {content.truncated ? <p className="dg-note">Document truncated at 2000 lines.</p> : null}
        </article>}
      </div>
    </>}
  </WorkspaceLayout>;
}

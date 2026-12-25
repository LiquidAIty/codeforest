// Entity: CodeGraph
// Relationship: Provides a separate annotated file browser for callers of the original file-list component.
// Actual source reader over the active repository's Git-tracked annotated files and documents.
import { useEffect, useMemo, useState } from 'react';
import { apiGet, enc, type SourceFile } from './api';
import WorkspaceLayout from './WorkspaceLayout';

type FileEntry = { file: string; kind: string; entities: string[] };

export default function FilesView({ initialFile, onSelectEntity, onSelectFile }: { initialFile?: string | null; onSelectEntity: (name: string) => void; onSelectFile?: (file: string) => void }) {
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>(initialFile || '');
  const [source, setSource] = useState<SourceFile | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let live = true;
    apiGet<{ files: FileEntry[]; docs: Array<{ file: string; kind: string }> }>('/api/codeforest/files').then(payload => {
      if (!live) return;
      setFiles([...payload.files, ...payload.docs.map(doc => ({ file: doc.file, kind: doc.kind, entities: [] as string[] }))]);
    }).catch(reason => { if (live) setError(String((reason as Error)?.message || reason)); });
    return () => { live = false; };
  }, []);

  useEffect(() => { if (initialFile) setSelected(initialFile); }, [initialFile]);

  useEffect(() => {
    if (!selected) { setSource(null); return; }
    let live = true;
    setLoading(true); setError('');
    apiGet<SourceFile>(`/api/codeforest/source?file=${enc(selected)}&startLine=1&endLine=400`)
      .then(value => { if (live) setSource(value); })
      .catch(reason => { if (live) { setSource(null); setError(String((reason as Error)?.message || reason)); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [selected]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const pool = needle ? files.filter(file => file.file.toLowerCase().includes(needle)) : files;
    return pool.slice(0, 400);
  }, [files, query]);
  const selectedEntry = files.find(file => file.file === selected);

  const loadAll = async (): Promise<void> => {
    if (!source) return;
    try { setSource(await apiGet<SourceFile>(`/api/codeforest/source?file=${enc(selected)}&startLine=1&endLine=${source.totalLines}`)); }
    catch (reason) { setError(String((reason as Error)?.message || reason)); }
  };

  return <WorkspaceLayout
    className="dg-files"
    contentClassName="dg-docs-reader"
    contentLabel="Source reader"
    sideClassName="dg-docs-list"
    sideLabel="Source and document files"
    side={<>
      <div className="dg-list-search">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.3" /></svg>
        <input aria-label="Filter files" placeholder="Filter…" value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="dg-docs-scroll">
        <ul className="dg-file-list">
          {visible.map(file => <li key={file.file}>
            <button type="button" className={`dg-doc-row ${selected === file.file ? 'is-selected' : ''}`} onClick={() => { setSelected(file.file); onSelectFile?.(file.file); }} title={file.file}>
              <span className="dg-doc-glyph" aria-hidden="true">{file.kind === 'test' ? '⚗' : file.kind === 'source' ? '▰' : '▤'}</span>
              <span className="dg-doc-name">{file.file.split('/').pop()}</span>
            </button>
          </li>)}
        </ul>
      </div>
      {visible.length === 400 && <p className="dg-note">Showing first 400 matches.</p>}
    </>}
  >
    {!selected && <div className="dg-empty"><span className="dg-empty-glyph" aria-hidden="true">▰</span><span>Select a file to read its source</span></div>}
    {selected && <>
      <header className="dg-doc-head">
        <code>{selected}</code>
        {selectedEntry?.entities.length ? <div className="dg-chip-list">
          {selectedEntry.entities.map(name => <button type="button" key={name} className="dg-chip" onClick={() => onSelectEntity(name)}>{name}</button>)}
        </div> : null}
      </header>
      <div className="dg-file-source-scroll">
        {loading && <p className="dg-note">Loading…</p>}
        {error && <p className="dg-error" role="alert">{error}</p>}
        {source && <>
          <div className="dg-source-meta dg-file-meta">{source.file}:{source.startLine}–{source.endLine} of {source.totalLines}</div>
          <div className="dg-source-line dg-file-source">
            {source.content.split('\n').map((line, index) => <div className="dg-file-source-line" key={source.startLine + index}>
              <span className="dg-line-no">{source.startLine + index}</span>
              <span className="dg-line-text">{line || ' '}</span>
            </div>)}
          </div>
          {source.truncated && <button type="button" className="dg-button dg-load-all" onClick={() => void loadAll()}>Load whole file</button>}
        </>}
      </div>
    </>}
  </WorkspaceLayout>;
}

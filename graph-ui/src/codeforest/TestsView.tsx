// Entity: Verification Impact
// Relationship: Separates selected test files from the searchable inventory and reports failed cases before runner details.
// Automated tests: the repository's actual runners, dispatched per selected path, on demand only.

import {useState} from 'react';
import type {EntityBundle} from './api';
import type {RecordedReview} from './review';

export type TestItem = {
  file?: string; name: string; fullName?: string;
  status: 'passed' | 'failed' | 'skipped'; durationMs?: number; message?: string;
};
export type TestRun = {
  runner: string; command: string; exitCode: number | null; signal?: string; timedOut: boolean;
  durationMs: number; passed: boolean; output: string; results: TestItem[]; files?: string[];
};
export type TestResult = {
  passed: boolean; runner: string; command: string; exitCode: number | null; signal?: string;
  timedOut: boolean; durationMs: number; output: string; runs: TestRun[];
  tests: TestItem[]; summary: { total: number; passed: number; failed: number; skipped: number };
};

const ANSI = /\u001b\[[0-9;]*m/g;
const STATUS_LABEL: Record<TestItem['status'], string> = { passed: 'PASS', failed: 'FAIL', skipped: 'SKIP' };

export default function TestsPanel({bundle,showSelected,selected,statuses,checked,setChecked,running,result,error,run,onOpenTest,onShowGraph,recordedEvidence}:{
  showSelected:()=>void;statuses?:Record<string,string>;bundle:EntityBundle|null; selected:string[]; checked:Record<string,boolean>;setChecked: React.Dispatch<React.SetStateAction<Record<string,boolean>>>;
  running:boolean;result:TestResult|null;error:string;run?:()=>void;onOpenTest:(file:string)=>void;onShowGraph?:()=>void;
  recordedEvidence?:RecordedReview|null;
}) {
  const tests=bundle?.tests||[];
  const chosen=Object.keys(checked).filter(f=>checked[f]);
  const [query,search]=useState('');
  const matches=tests.filter(t=>t.file.toLowerCase().includes(query.trim().toLowerCase()));
  const rowsFor=(rows:typeof tests)=><ul className="dg-test-list">
      {rows.map(test => <li key={test.file}>
        <div className="dg-test-row">
          <input type="checkbox" aria-label={`Select ${test.file}`} checked={Boolean(checked[test.file])}
            onChange={event => setChecked(current => ({ ...current, [test.file]: event.target.checked }))} />
          {onOpenTest
            ? <button type="button" className="dg-test-name dg-test-name-button" title={test.file}
                onClick={() => onOpenTest(test.file)}>{test.file.split('/').pop()}</button>
            : <span className="dg-test-name" title={test.file}>{test.file.split('/').pop()}</span>}
          {statuses?.[test.file]&&<small style={{color:statuses[test.file]==='failed'?'#ff8a8f':statuses[test.file]==='passed'?'#97e3b6':'inherit'}}>{statuses[test.file]}</small>}
          <span className="dg-test-dir">{test.file.slice(0, Math.max(0, test.file.length - test.file.split('/').pop()!.length))}</span>
        </div>
      </li>)}
    </ul>;
  return <div className="dg-tests-panel" data-testid="codeforest-tests-panel">
    <div className="dg-tests-actions">
      <button className="dg-inline-button" title="Show selected tests on graph" disabled={!chosen.length} onClick={showSelected}>{chosen.length} selected</button>
      <button type="button" className="dg-inline-button" aria-label="Select all tests" onClick={() => setChecked(Object.fromEntries(tests.map(test => [test.file, true])))}>All</button>
      <button type="button" className="dg-inline-button" aria-label="Deselect all tests" onClick={() => setChecked({})}>None</button>
      {run&&<button type="button" className="dg-button" onClick={() => void run()} disabled={running || chosen.length === 0}>
        {running ? 'Running…' : `Run ${chosen.length || ''}`}
      </button>}
    </div>
    {recordedEvidence?.state==='recorded'&&<section className="cf-recorded-tests" aria-label="Recorded Goal tests">
      <div className="cf-line" role="status">
        <strong>Recorded Goal tests</strong>
        {recordedEvidence.summary?<>
          <span>{recordedEvidence.summary.passed} passed</span>
          <span className={recordedEvidence.summary.failed?'cf-red':''}>{recordedEvidence.summary.failed} failed</span>
          {!!recordedEvidence.summary.skipped&&<span>{recordedEvidence.summary.skipped} skipped</span>}
        </>:<span>{recordedEvidence.outcome||'recorded'}</span>}
        {recordedEvidence.head&&<small>at {recordedEvidence.head.slice(0,8)}</small>}
        {recordedEvidence.recordedAfterGoalCompletion&&<small>recorded after Goal completion</small>}
      </div>
      {recordedEvidence.incomplete&&<p className="cf-amber">The recorded test run was incomplete.</p>}
      {!!recordedEvidence.paths?.length&&<div className="cf-line">{recordedEvidence.paths.map(file=>
        <button type="button" key={file} className="dg-inline-button" title={file} onClick={()=>onOpenTest(file)}>{file.split('/').pop()}</button>)}</div>}
      {!!recordedEvidence.cases?.length&&<details><summary>Recorded cases · {recordedEvidence.cases.length}</summary>
        <ul className="dg-test-results">{recordedEvidence.cases.map((item,index)=>
          <li key={(item.file||'')+':'+(item.name||'')+':'+index} className={'dg-test-result is-'+(item.status||'recorded')}>
            <span className="dg-test-result-status">{item.status==='passed'?'PASS':item.status==='failed'?'FAIL':item.status||'REC'}</span>
            <div className="dg-test-result-main"><span className="dg-test-result-name">{item.name||item.file||'test'}</span>
              {item.file&&<button type="button" className="dg-test-result-file dg-test-result-file-button" onClick={()=>onOpenTest(item.file!)}>{item.file}</button>}</div>
          </li>)}</ul>
      </details>}
    </section>}
    {error&&<p role="alert" className="dg-error">{error}</p>}
    {result&&<>
      <div className="cf-line" role="status"><strong>{result.summary.total} cases</strong>
        <span>{result.summary.passed} passed</span><span className={result.summary.failed?'cf-red':''}>{result.summary.failed} failed</span>
        {!!result.summary.skipped&&<span>{result.summary.skipped} skipped</span>}
        {onShowGraph&&<button className="dg-inline-button" onClick={onShowGraph}>Show on graph</button>}
      </div>
      {result.runs.some(r=>r.timedOut||(!r.passed&&!r.results.length))&&<p className="cf-amber">Incomplete run. Check runner output.</p>}
      {result.tests.filter(t=>t.status==='failed').map((t,i)=><details key={i}><summary className="cf-red">{t.name}</summary>
        {t.file&&<button className="dg-inline-button cf-path" onClick={()=>onOpenTest?.(t.file!)}>{t.file}</button>}
        {t.message&&<pre className="dg-test-output">{t.message.replace(ANSI,'')}</pre>}</details>)}
    </>}
    {!!chosen.length&&<details><summary>Selected files · {chosen.length}</summary>{rowsFor(tests.filter(t=>checked[t.file]))}</details>}
    {tests.length?<details><summary>All test files · {tests.length}</summary>
      <input type="search" aria-label="Search test files" className="cf-search" placeholder="Find a test file" value={query} onChange={e=>search(e.target.value)}/>
      {matches.length?rowsFor(matches):<small>No matching files. Try another name.</small>}
    </details>:<small>{selected.length?'No tests linked to these Entities.':'No test files discovered.'}</small>}
    {result&&<details><summary>Runner details · {result.runner} · {(result.durationMs/1000).toFixed(1)}s</summary>
      <div className="dg-test-output-scroll">
        {(result.runs || []).map((run, runIndex) => <section className="dg-test-run" key={`${run.runner}:${run.command}:${runIndex}`}>
          <header className="dg-test-run-head">
            <span className="dg-test-runner">{run.runner}</span>
            <code className="dg-test-command">{run.command}</code>
            <span className={`dg-test-run-status ${run.passed ? 'is-pass' : 'is-fail'}`}>{run.passed ? 'PASS' : run.timedOut ? 'TIMEOUT' : `exit ${run.exitCode ?? '—'}`}</span>
          </header>
          {run.results.length > 0
            ? <ul className="dg-test-results">
              {run.results.map((test, index) => <li key={`${test.file || ''}:${test.fullName || test.name}:${index}`} className={`dg-test-result is-${test.status}`}>
                <span className="dg-test-result-status">{STATUS_LABEL[test.status]}</span>
                <div className="dg-test-result-main">
                  <span className="dg-test-result-name">{test.name}</span>
                  {test.file ? <button type="button" className="dg-test-result-file dg-test-result-file-button"
                    onClick={() => onOpenTest?.(test.file!)}>{test.file}</button> : null}
                  {test.message ? <pre className="dg-test-result-message">{test.message.replace(ANSI, '')}</pre> : null}
                </div>
                {test.durationMs !== undefined ? <span className="dg-test-result-time">{test.durationMs} ms</span> : null}
              </li>)}
            </ul>
            : <p className="dg-note">This runner returned no individual test results. Its output remains available below.</p>}
          {run.output ? <details className="dg-test-raw">
            <summary>Runner output</summary>
            <pre className="dg-test-output">{run.output.replace(ANSI, '') || '(no output)'}</pre>
          </details> : null}
        </section>)}
        {(result.runs?.length ?? 0) > 0 ? null : <pre className="dg-test-output">{result.output.replace(ANSI, '') || '(no output)'}</pre>}
      </div>
    </details>}
  </div>;
}

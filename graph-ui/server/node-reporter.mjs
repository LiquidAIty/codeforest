// Entity: Verification Impact
// Relationship: Streams Node test case results with the test filename and source position.
export default async function* report(events) {
  for await(const {type,data:d} of events) {
    if (type==='test:coverage') {
      for(const file of d.summary?.files||[]) yield '@@cf '+JSON.stringify({coverage:file.path,lines:file.coveredLineCount,total:file.totalLineCount})+'\n';
      continue;
    }
    const status=type==='test:start'?'running':type==='test:fail'?'failed':type==='test:pass'?(d.skip||d.todo?'skipped':'passed'):null;
    if(!status||d.details?.type==='suite'||d.details?.error?.failureType==='subtestsFailed')continue;
    const row={file:d.file,name:d.name,fullName:d.name+' @'+d.line+':'+d.column,status,
      durationMs:d.details?.duration_ms,message:String(d.details?.error?.cause?.message||d.details?.error?.message||'').slice(0,4000)};
    yield '@@cf '+JSON.stringify(row)+'\n';
  }
}

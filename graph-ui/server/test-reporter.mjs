// Entity: Verification Impact
// Relationship: Forwards individual Vitest and Playwright outcomes through the runner event stream.
function send(file,name,fullName,status,durationMs,message) {
  process.stdout.write('@@cf '+JSON.stringify({file,name,fullName,status,durationMs,message:message?.slice(0,4000)})+'\n');
}
export default class Reporter {
  onTestCaseReady(test) { send(test.module.moduleId,test.name,test.fullName,'running'); }
  onTestCaseResult(test) {
    const result=test.result();
    if (!result) return;
    send(test.module.moduleId,test.name,test.fullName,result.state==='skipped'?'skipped':result.state,
      test.diagnostic()?.duration,result.errors?.[0]?.message);
  }
  onTestBegin(test) { send(test.location.file,test.title,test.titlePath().join(' › '),'running'); }
  onTestEnd(test,result) {
    send(test.location.file,test.title,test.titlePath().join(' › '),result.status==='passed'?'passed':
      result.status==='skipped'?'skipped':'failed',result.duration,result.error?.message||result.status);
  }
}

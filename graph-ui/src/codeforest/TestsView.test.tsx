// Entity: Verification Impact
// Relationship: Verifies recorded review evidence is visible in the existing Tests view without inventing a live run.
import {expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import TestsPanel from './TestsView';

it('shows recorded Goal tests with the tested commit and disclosure note',()=>{
  const html=renderToStaticMarkup(<TestsPanel bundle={{tests:[]} as any} showSelected={()=>{}} selected={[]} checked={{}}
    setChecked={()=>{}} running={false} result={null} error="" run={()=>{}} onOpenTest={()=>{}}
    recordedEvidence={{state:'recorded',outcome:'completed',head:'b'.repeat(40),paths:['focused.test.mjs'],
      summary:{total:2,passed:2,failed:0,skipped:0},cases:[{file:'focused.test.mjs',name:'works',status:'passed'}],
      incomplete:false,recordedAfterGoalCompletion:true}}/>);
  expect(html).toContain('Recorded Goal tests');
  expect(html).toContain('2 passed');
  expect(html).toContain('recorded after Goal completion');
  expect(html).toContain('bbbbbbbb');
  expect(html).toContain('focused.test.mjs');
});

// Entity: Change Review
// Relationship: Verifies reported activity and keeps rename, proposal and test evidence distinct.
import {expect,it} from 'vitest';
import {compareFiles,observedReview,recordedTestStatuses} from './review';
it('uses only completed reported read and edit events as observed evidence',()=>{
  const commands=[
    {id:'1',name:'read',command:'',state:'complete' as const,startedAt:1,output:'',files:['one.ts'],fileEffect:'read' as const},
    {id:'2',name:'edit',command:'',state:'complete' as const,startedAt:2,output:'',files:['two.ts'],fileEffect:'edit' as const},
    {id:'3',name:'edit',command:'',state:'failed' as const,startedAt:3,output:'',files:['failed.ts'],fileEffect:'edit' as const},
    {id:'4',name:'edit',command:'',state:'running' as const,startedAt:4,output:'',files:['pending.ts'],fileEffect:'edit' as const},
  ];
  expect(observedReview({available:true,commands,active:1},['one.ts','inspected.ts'])).toEqual({reads:['one.ts','inspected.ts'],edits:['two.ts']});
});
it('matches old names without counting test selection as implementation',()=>{
  const plan={startCommit:'',files:['a','b','c'],tests:['t'],preexisting:['p'],entities:[]};
  const entries=['a','moved','t','p'].map(path=>({path,from:path==='moved'?'b':undefined,code:'M',staged:false,untracked:false,deleted:false}));
  const review=compareFiles(plan,entries);
  expect(review.matched).toEqual(['a','moved']);
  expect(review.unchanged).toEqual(['c']);
  expect(review.unexpected).toEqual(['t','p']);
  expect(compareFiles(null,entries).unexpected).toEqual([]);
});

it('maps frozen handoff test evidence to test-file states without guessing a failed file',()=>{
  expect(recordedTestStatuses(null)).toEqual({});
  expect(recordedTestStatuses({state:'not_recorded',reason:'no_matching_test_run'})).toEqual({});
  expect(recordedTestStatuses({
    state:'recorded',outcome:'completed',summary:{total:3,passed:2,failed:1,skipped:0},paths:['a.test.ts','b.test.ts'],
    cases:[{file:'a.test.ts',status:'passed'},{file:'b.test.ts',status:'failed'},{file:'b.test.ts',status:'passed'}],
  })).toEqual({'a.test.ts':'passed','b.test.ts':'failed'});
  expect(recordedTestStatuses({state:'recorded',outcome:'completed',summary:{total:3,passed:2,failed:0,skipped:1},
    paths:['focused.test.mjs','skipped.test.ts','unverified.test.ts'],
    cases:[{file:'focused.test.mjs',status:'passed'},{file:'skipped.test.ts',status:'skipped'}]})).toEqual({
    'focused.test.mjs':'passed','skipped.test.ts':'untested','unverified.test.ts':'untested',
  });
  expect(recordedTestStatuses({state:'recorded',outcome:'completed',summary:{total:1,passed:1,failed:0,skipped:0},
    paths:['focused.test.mjs'],cases:[]})).toEqual({'focused.test.mjs':'untested'});
});

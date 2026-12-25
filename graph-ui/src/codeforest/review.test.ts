// Entity: Change Review
// Relationship: Confirms that renames, absent proposals and independent test selections keep distinct counts.
import {expect,it} from 'vitest';
import {compareFiles,recordedTestStatuses} from './review';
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

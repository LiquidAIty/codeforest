// Entity: Change Review
// Relationship: Confirms that renames, absent proposals and independent test selections keep distinct counts.
import {expect,it} from 'vitest';
import {compareFiles} from './review';
it('matches old names without counting test selection as implementation',()=>{
  const plan={startCommit:'',files:['a','b','c'],tests:['t'],preexisting:['p'],entities:[]};
  const entries=['a','moved','t','p'].map(path=>({path,from:path==='moved'?'b':undefined,code:'M',staged:false,untracked:false,deleted:false}));
  const review=compareFiles(plan,entries);
  expect(review.matched).toEqual(['a','moved']);
  expect(review.unchanged).toEqual(['c']);
  expect(review.unexpected).toEqual(['t','p']);
  expect(compareFiles(null,entries).unexpected).toEqual([]);
});

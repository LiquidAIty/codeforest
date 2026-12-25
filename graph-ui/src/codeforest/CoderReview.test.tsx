// @vitest-environment jsdom
// Entity: Agent Integration
// Relationship: Exercises DeepSeek connection status and the read-only Codex review handoff without a running provider.
import {afterEach,expect,it,vi} from 'vitest';
import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {CoderReview,useCoder} from './CoderReview';

let root:Root|undefined;
const host=document.createElement('div');
const handoff={id:'11111111-1111-1111-1111-111111111111',requestId:'11111111-1111-1111-1111-111111111111',
  goal:{id:'goal-1',revision:2,objective:'Finish the CodeForest bridge\nKeep the graph intact',phase:'complete'},
  baseline:{head:'a'.repeat(40),branch:'main'},final:{head:'b'.repeat(40),branch:'main',headChanged:true},
  scope:{files:['file.ts'],tests:['file.test.ts'],preserve:[]},
  verification:{state:'recorded',summary:{total:2,passed:2,failed:0,skipped:0}},completedAt:'2026-12-25T11:00:00.000Z'};
const ready={label:'CodeForest development',state:'ready',threadId:'session-fixture',title:'Finish plugin',model:'deepseek',
  active:false,goal:{goal:{phase:'complete',revision:2,objective:'Finish the CodeForest bridge'}},review:handoff};
function Fixture(){
  const connection=useCoder('fixture-view',true);
  return <CoderReview connection={connection}/>;
}
async function mount(state:unknown){
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',async()=>({ok:true,json:async()=>({coder:state})}));
  root=createRoot(host);
  await act(async()=>{root!.render(<Fixture/>);await Promise.resolve();});
}
function button(name:string){return Array.from(host.querySelectorAll('button')).find(element=>element.textContent===name);}
afterEach(()=>{act(()=>root?.unmount());root=undefined;host.replaceChildren();vi.unstubAllGlobals();});

it('shows the live DeepSeek session and a frozen Codex review handoff',async()=>{
  await mount(ready);
  expect(host.querySelector('summary')?.textContent).toBe('Connections');
  expect(host.textContent).toContain('DeepSeek connected · Finish plugin');
  expect(host.textContent).toContain('Codex review ready');
  expect(host.textContent).toContain('Finish the CodeForest bridge');
  expect(host.textContent).toContain('aaaaaaaaaa → bbbbbbbbbb');
  expect(host.textContent).toContain('2 passed · 0 failed');
  expect(host.textContent).toContain('Pick up the latest completed Goal review');
  expect(host.querySelector('[aria-label="Codex conversation"]')).toBeNull();
  expect(host.querySelector('select')).toBeNull();
  expect(button('Trust this connection')).toBeUndefined();
  expect(button('Revoke trust')).toBeUndefined();
});

it('explains an unavailable DeepSeek bridge without offering Codex controls',async()=>{
  await mount({label:'CodeForest development',state:'unavailable',reason:'dsh_bridge_unavailable'});
  expect(host.textContent).toContain('Open DeepSeek Harness');
  expect(host.textContent).toContain('No completed DeepSeek task');
  expect(host.querySelector('select')).toBeNull();
});

it('says when a completed handoff has no recorded tests',async()=>{
  await mount({...ready,review:{...handoff,verification:{state:'not_recorded'},missingEvidence:['test_evidence','goal_scope']}});
  expect(host.textContent).toContain('No test evidence recorded');
  expect(host.textContent).toContain('Missing evidence: test evidence · goal scope');
  expect(host.textContent).toContain('Codex review ready');
});

it('keeps a disconnected local provider discoverable',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',async()=>({ok:false,json:async()=>({error:'local_only'})}));
  root=createRoot(host);
  await act(async()=>{root!.render(<Fixture/>);await Promise.resolve();});
  expect(host.textContent).toContain('DeepSeek connection unavailable');
  expect(button('Retry')).toBeDefined();
  expect(host.querySelector('select')).toBeNull();
});

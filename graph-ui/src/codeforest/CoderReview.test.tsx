// @vitest-environment jsdom
// Entity: Agent Integration
// Relationship: Exercises isolated local review, one-time trust and native permission controls without a running provider.
import {afterEach,expect,it,vi} from 'vitest';
import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {CoderReview,useCoder} from './CoderReview';

let root:Root;
const host=document.createElement('div');
const coder={threadId:'thread-A',threadKind:'dedicated',state:'ready',label:'Fixture',
  messaging:{canTrust:true,enabled:false,key:'scope-A',account:'account',connector:'test'}};
function Fixture(){
  const connection=useCoder('fixture-view',true);
  return <CoderReview connection={connection} show={()=>{}}/>;
}
async function mount(state:unknown){
  const actions:Record<string,string>[]=[];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',async(_url:string,options:RequestInit)=>{
    const payload=JSON.parse(String(options.body));
    if(payload.action!=='status')actions.push(payload);
    return {ok:true,json:async()=>({coder:state})};
  });
  root=createRoot(host);
  await act(async()=>root.render(<Fixture/>));
  expect(actions).toHaveLength(0);
  return actions;
}
function button(name:string){return Array.from(host.querySelectorAll('button')).find(b=>b.textContent===name);}
afterEach(()=>{act(()=>root.unmount());vi.unstubAllGlobals();});
it.each([['message','Accept message','accept'],['task','Authorize task','accept'],['task','Decline','decline']])('reviews %s with %s',async(mode,label,action)=>{
  const actions=await mount({...coder,incoming:{mode,id:'one',threadId:'thread-A',prompt:'Fixture text',branch:'main',head:'12345678'}});
  expect(host.textContent).toContain('Waiting for review');
  expect(host.textContent).toContain('Fixture text');
  expect(host.querySelector('details')?.open).toBe(true);
  await act(async()=>button(label)!.click());
  expect(actions).toEqual([expect.objectContaining({action,requestId:'one'})]);
});
it('trust never accepts the displayed task',async()=>{
  const actions=await mount({...coder,incoming:{id:'old',mode:'task',threadId:'thread-A',prompt:'Local only',head:'0'}});
  await act(async()=>button('Trust this connection')!.click());
  expect(actions).toEqual([{action:'trust',requestId:'thread-A',answer:'scope-A'}]);
});
it('revocation targets the selected conversation',async()=>{
  const actions=await mount({...coder,messaging:{...coder.messaging,enabled:true,canRevoke:true}});
  await act(async()=>button('Revoke trust')!.click());
  expect(actions).toEqual([{action:'revoke-trust',requestId:'thread-A'}]);
});
it('does not offer approval for an unknown native target',async()=>{
  await mount({...coder,waiting:{requestId:'pending',question:{kind:'item/commandExecution/requestApproval'}}});
  expect(button('Allow once')).toBeUndefined();
  expect(button('Deny')).toBeDefined();
});
it('keeps access discoverable when no provider is available',async()=>{
  await mount(null);
  expect(host.textContent).toContain('ChatGPT and Codex');
  expect(button('Trust this connection')).toBeUndefined();
});

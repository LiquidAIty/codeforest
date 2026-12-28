// @vitest-environment jsdom
// Entity: Agent Integration
// Relationship: Verifies view connection and explicit Git refresh without recurring commands.
import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {useSignals} from './useSignals';

vi.mock('./api',()=>({
  apiUrl:(value:string)=>value,
  workspaceHost:()=>null,
  apiGet:vi.fn(async (url:string)=>url.includes('/activity')?{work:null}:{
    root:'C:/fixture',branch:'main',head:'abc',entries:[],excluded:0,
  }),
}));
import {apiGet} from './api';

let view:Root|undefined;
let stream:FakeEvents|undefined;
let signals:ReturnType<typeof useSignals>;
class FakeEvents {
  onmessage:((event:{data:string})=>void)|null=null;
  onerror:(()=>void)|null=null;
  constructor(){stream=this;}
  close(){}
}
function Fixture(){
  signals=useSignals('C:/fixture',null,()=>{}, {},()=>{});
  return <span>{signals.connected?'connected':'waiting'}</span>;
}
afterEach(()=>{act(()=>view?.unmount());view=undefined;stream=undefined;vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();});

it('does not poll Git on connection, but honors an explicit refresh',async()=>{
  vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('EventSource',FakeEvents);vi.stubGlobal('fetch',vi.fn(async()=>({ok:true})));
  const host=document.createElement('div');view=createRoot(host);
  await act(async()=>{view!.render(<Fixture/>);});
  await act(async()=>{stream!.onmessage?.({data:JSON.stringify({kind:'connected'})});});
  await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
  expect(vi.mocked(apiGet).mock.calls.filter(([url])=>url.includes('/git/status'))).toHaveLength(0);
  await act(async()=>{signals.retryGit();});
  expect(vi.mocked(apiGet).mock.calls.filter(([url])=>url.includes('/git/status'))).toHaveLength(1);
  await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
  expect(vi.mocked(apiGet).mock.calls.filter(([url])=>url.includes('/git/status'))).toHaveLength(1);
});

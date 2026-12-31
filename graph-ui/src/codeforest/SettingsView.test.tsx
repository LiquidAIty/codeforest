// @vitest-environment jsdom
// Entity: Repository Selection
// Relationship: Verifies the folder button opens the native picker and applies its result.
import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import SettingsView from './SettingsView';

vi.mock('./api',()=>({apiGet:vi.fn(),apiUrl:(url:string)=>url,workspaceHost:()=>undefined}));
vi.mock('./LiquidFilmSettings',()=>({LiquidFilmSettings:()=>null,useLiquidFilmAppearance:()=>null}));
let root:Root|undefined;
const container=document.createElement('div');
afterEach(()=>{act(()=>root?.unmount());root=undefined;container.replaceChildren();vi.unstubAllGlobals();});

it('opens the folder picker and switches only after a folder is selected',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const fetchMock=vi.fn(async()=>({ok:true,json:async()=>({root:'C:/chosen'})}));
  vi.stubGlobal('fetch',fetchMock);
  const switchFolder=vi.fn();root=createRoot(container);
  await act(async()=>{root!.render(<SettingsView repo={{root:'C:/current',name:'current',source:'explicit'}} view="view-id" busy={false} refresh={()=>{}} switchFolder={switchFolder}/>);});
  const button=[...container.querySelectorAll('button')].find(item=>item.textContent==='Choose folder')!;
  await act(async()=>{button.click();await Promise.resolve();});
  expect(fetchMock).toHaveBeenCalledWith('/api/codeforest/choose-folder',expect.objectContaining({method:'POST',headers:expect.objectContaining({'x-codeforest-view':'view-id'})}));
  expect(switchFolder).toHaveBeenCalledWith('C:/chosen');
});

it('resets the CodeForest session from Settings after confirmation',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('confirm',()=>true);
  const fetchMock=vi.fn(async()=>({ok:true,json:async()=>({started:true,cleared:{}})}));
  vi.stubGlobal('fetch',fetchMock);
  const refresh=vi.fn();root=createRoot(container);
  await act(async()=>{root!.render(<SettingsView repo={{root:'C:/current',name:'current',source:'explicit'}} view="view-id" busy={false} refresh={refresh} switchFolder={()=>{}}/>);});
  const button=[...container.querySelectorAll('button')].find(item=>item.textContent==='Reset CodeForest')!;
  await act(async()=>{button.click();await Promise.resolve();await Promise.resolve();});
  expect(fetchMock).toHaveBeenCalledWith('/api/codeforest/session/reset',expect.objectContaining({method:'POST',headers:expect.objectContaining({'x-codeforest-view':'view-id'})}));
  expect(refresh).toHaveBeenCalled();
  expect(container.textContent).toContain('CodeForest session reset.');
});

it('leaves the current folder unchanged when the picker is cancelled',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({root:null})})));
  const switchFolder=vi.fn();root=createRoot(container);
  await act(async()=>{root!.render(<SettingsView repo={{root:'C:/current',name:'current',source:'explicit'}} view="view-id" busy={false} refresh={()=>{}} switchFolder={switchFolder}/>);});
  const button=[...container.querySelectorAll('button')].find(item=>item.textContent==='Choose folder')!;
  await act(async()=>{button.click();await Promise.resolve();});
  expect(switchFolder).not.toHaveBeenCalled();
});

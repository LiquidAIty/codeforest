// @vitest-environment jsdom
// Entity: CodeGraph
// Relationship: Verifies graph pie selectors toggle visible layers and the Entity filter remains discoverable.
import {afterEach,expect,it,vi} from 'vitest';
import {act,useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {GraphPanel} from './GraphPanels';
import {PREF_DEFAULTS} from './codeforestPreferences';

let root:Root;
const host=document.createElement('div');
const file={id:'file:src/App.tsx',kind:'file',name:'App.tsx',file:'src/App.tsx',fileType:'TSX'};
const projection={
  graph:{nodes:[file],links:[]},edges:[],byNative:new Map([
    [1,{id:1,label:'Function',name:'render',file_path:'src/App.tsx'}],
    [2,{id:2,label:'Variable',name:'state',file_path:'src/App.tsx'}],
  ]),
  owner:new Map([[1,'src/App.tsx'],[2,'src/App.tsx']]),byFile:new Map(),byId:new Map([[file.id,file]]),
};
const summaries=[{name:'Entity A',codeCount:1,testCount:0,docCount:0},{name:'Entity B',codeCount:1,testCount:0,docCount:0}];
const inert={
  visible:new Set<string>(),summaries,checked:new Set<string>(),toggleFile:()=>{},show:()=>{},curated:true,remaining:false,
  onMembership:()=>{},selected:new Set<string>(),onEntity:()=>{},architecture:false,documents:false,toggleArchitecture:()=>{},
  toggleDocuments:()=>{},mode:'All',setMode:()=>{},pan:false,togglePan:()=>{},freeze:false,toggleFreeze:()=>{},labels:false,
  toggleLabels:()=>{},relations:new Set<string>(),setRelations:()=>{},lens:{details:[],edges:[],available:0},
  detailScope:'Selected file',setDetailScope:()=>{},follow:false,onFollow:()=>{},retry:()=>{},loading:'',onDetail:()=>{},
  ready:true,error:'',colors:PREF_DEFAULTS.colors,sortBy:'Entity',colorBy:'Role',onOrder:()=>{},onColor:()=>{},choose:()=>{},
  showEdges:true,toggleEdges:()=>{},showEntities:true,toggleEntities:()=>{},categories:['Archived'],hidden:new Set<string>(),
  toggleCategory:()=>{},
} as const;

function Fixture({initialStructure=false,onStructure}:{initialStructure?:boolean;onStructure?:(value:boolean)=>void}){
  const [types,setTypes]=useState(new Set(['Function']));
  const [structure,setStructure]=useState(initialStructure);
  const [hideExtensions,setHideExtensions]=useState(new Set<string>());
  const [density,setDensity]=useState(12);
  return <GraphPanel {...inert as any} projection={projection as any}
    hideExtensions={hideExtensions} toggleExtension={extension=>setHideExtensions(next=>{
      const value=new Set(next);if(value.has(extension))value.delete(extension);else value.add(extension);return value;
    })}
    types={types} setTypes={setTypes} structure={structure} setStructure={value=>{setStructure(value);onStructure?.(value);}}
    density={density} setDensity={setDensity}/>;
}

afterEach(()=>{act(()=>root?.unmount());host.remove();});

async function mount(options?:{initialStructure?:boolean;onStructure?:(value:boolean)=>void}){
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  root=createRoot(host);
  await act(async()=>root.render(<Fixture {...options}/>));
}

it('clicking a CodeGraph node type turns on the overlay and reveals its nodes',async()=>{
  const changed=vi.fn();
  await mount({initialStructure:false,onStructure:changed});
  expect(host.querySelector('.cf-symbols output')?.textContent).toBe('Off');
  const slice=host.querySelector<SVGGElement>('g[aria-label*="Variable CodeGraph nodes"]')!;
  expect(slice.getAttribute('aria-pressed')).toBe('false');
  await act(async()=>{slice.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  expect(slice.getAttribute('aria-pressed')).toBe('true');
  expect(changed).toHaveBeenCalledWith(true);
  expect(host.querySelector('.cf-symbols output')?.textContent).toBe('12');
});

it('keeps the Entity checkbox filter visible without opening a collapsed section',async()=>{
  await mount();
  const entities=[...host.querySelectorAll('details')].find(section=>section.querySelector('summary')?.textContent?.startsWith('Entities'))!;
  expect(entities).toBeDefined();
  expect(entities.hasAttribute('open')).toBe(true);
  expect(entities.querySelectorAll('input[type="checkbox"]')).toHaveLength(summaries.length);
});

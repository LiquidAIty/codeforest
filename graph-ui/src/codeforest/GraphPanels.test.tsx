// @vitest-environment jsdom
// Entity: CodeGraph
// Relationship: Verifies the file-type donut follows checked Entities and uses the graph's shared colors.
import {afterEach,expect,it,vi} from 'vitest';
import {act,useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {GraphPanel} from './GraphPanels';
import {PREF_DEFAULTS} from './codeforestPreferences';

let root:Root;
const host=document.createElement('div');
const appFile={id:'file:src/App.tsx',kind:'file',name:'App.tsx',file:'src/App.tsx',fileType:'TSX',entities:['Entity A']};
const pyFile={id:'file:src/model.py',kind:'file',name:'model.py',file:'src/model.py',fileType:'Python',entities:['Entity B']};
const docFile={id:'file:README.md',kind:'doc',name:'README.md',file:'README.md',fileType:'Markdown',entities:['Entity B']};
const projection={
  graph:{nodes:[appFile,pyFile,docFile],links:[]},edges:[],byNative:new Map([
    [1,{id:1,label:'Function',name:'render',file_path:'src/App.tsx'}],
    [2,{id:2,label:'Variable',name:'state',file_path:'src/App.tsx'}],
  ]),
  owner:new Map([[1,'src/App.tsx'],[2,'src/App.tsx']]),byFile:new Map(),
  byId:new Map([[appFile.id,appFile],[pyFile.id,pyFile],[docFile.id,docFile]]),
};
const summaries=[{name:'Entity A',codeCount:1,testCount:0,docCount:0},{name:'Entity B',codeCount:1,testCount:0,docCount:0}];
const inert={
  visible:new Set<string>(),summaries,checked:new Set<string>(),toggleFile:()=>{},show:()=>{},curated:true,remaining:false,
  onMembership:()=>{},architecture:false,documents:false,toggleArchitecture:()=>{},
  toggleDocuments:()=>{},mode:'All',setMode:()=>{},pan:false,togglePan:()=>{},freeze:false,toggleFreeze:()=>{},labels:false,
  toggleLabels:()=>{},relations:new Set<string>(),setRelations:()=>{},lens:{details:[],edges:[],available:0},
  detailScope:'Selected file',setDetailScope:()=>{},follow:false,onFollow:()=>{},retry:()=>{},loading:'',onDetail:()=>{},
  ready:true,error:'',colors:PREF_DEFAULTS.colors,choose:()=>{},
  showEdges:true,toggleEdges:()=>{},showEntities:true,toggleEntities:()=>{},categories:['Archived'],hidden:new Set<string>(),
  toggleCategory:()=>{},resetSelection:()=>{},
} as const;

function Fixture({initialSelected=[],onStructure}:{initialSelected?:string[];onStructure?:(value:boolean)=>void}){
  const [types,setTypes]=useState(new Set(['Function']));
  const [structure,setStructure]=useState(false);
  const [hideExtensions,setHideExtensions]=useState(new Set<string>());
  const [density,setDensity]=useState(12);
  const [selected,setSelected]=useState(new Set(initialSelected));
  const [entityFilter,setEntityFilter]=useState(initialSelected.length>0);
  return <GraphPanel {...inert as any} projection={projection as any}
    selected={selected} entityFilter={entityFilter}
    onEntity={next=>{setSelected(next);setEntityFilter(next.size>0);}}
    hideExtensions={hideExtensions} toggleExtension={extension=>setHideExtensions(next=>{
      const value=new Set(next);if(value.has(extension))value.delete(extension);else value.add(extension);return value;
    })}
    types={types} setTypes={setTypes} structure={structure} setStructure={value=>{setStructure(value);onStructure?.(value);}}
    density={density} setDensity={setDensity}/>;
}

afterEach(()=>{act(()=>root?.unmount());host.remove();});

async function mount(options?:{initialSelected?:string[];onStructure?:(value:boolean)=>void}){
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  root=createRoot(host);
  await act(async()=>root.render(<Fixture {...options}/>));
}

it('shows one file-type donut with the graph language colors and no sort or color dropdowns',async()=>{
  await mount();
  expect(host.querySelectorAll('.cf-pie-selector')).toHaveLength(1);
  expect(host.querySelector('[aria-label="File types selector"]')).not.toBeNull();
  expect(host.querySelector('[aria-label="CodeGraph node type selector"]')).toBeNull();
  expect(host.textContent).not.toContain('Sort by');
  expect(host.textContent).not.toContain('Color by');
  expect(host.querySelector('g[aria-label*=".tsx files"] path')?.getAttribute('fill')).toBe(PREF_DEFAULTS.colors.tsx);
  expect(host.querySelector('g[aria-label*=".py files"] path')?.getAttribute('fill')).toBe(PREF_DEFAULTS.colors.python);
  expect(host.querySelector('g[aria-label*=".md files"] path')?.getAttribute('fill')).toBe(PREF_DEFAULTS.colors.markdown);
});

it('feeds the donut from checked Entities, shows their checkboxes below it, and keeps selections toggleable',async()=>{
  await mount({initialSelected:['Entity B']});
  expect(host.querySelector('g[aria-label*=".py files"]')).not.toBeNull();
  expect(host.querySelector('g[aria-label*=".md files"]')).not.toBeNull();
  expect(host.querySelector('g[aria-label*=".tsx files"]')).toBeNull();
  const entities=[...host.querySelectorAll('details')].find(section=>section.classList.contains('cf-entity-choices'))!;
  expect(entities).toBeDefined();
  expect(entities.hasAttribute('open')).toBe(true);
  const boxes=[...entities.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  expect(boxes).toHaveLength(summaries.length);
  expect(boxes[0].checked).toBe(false);
  expect(boxes[1].checked).toBe(true);
  await act(async()=>{boxes[0].dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  expect(host.querySelector('g[aria-label*=".tsx files"]')).not.toBeNull();
});

it('keeps file-type slices clickable for file selection',async()=>{
  await mount();
  const slice=host.querySelector<SVGGElement>('g[aria-label*=".tsx files"]')!;
  expect(slice.getAttribute('aria-pressed')).toBe('true');
  await act(async()=>{slice.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  expect(host.querySelector('g[aria-label*=".tsx files"]')?.getAttribute('aria-pressed')).toBe('false');
});

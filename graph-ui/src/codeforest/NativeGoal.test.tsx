// @vitest-environment jsdom
// Entity: Agent Integration
// Relationship: Verifies the read-only native Goal view, TODO projection and the retained opening CodeForest selection.
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import NativeGoal,{goalSelectionKey,normalizeGoalSelection,planSelectionKey,readGoalSelection,type GoalSelection,type NativeGoalProjection} from './NativeGoal';

let root:Root|null=null;
let host:HTMLDivElement;

function projection(createdAt=Date.now()):NativeGoalProjection{
  return {goal:{id:'goal-1',revision:2,objective:'Ship the reviewed change',phase:'active',maxGoalRounds:10},
    roundsStarted:2,createdAt,updatedAt:createdAt};
}
function selection(files=['src/a.ts']):GoalSelection{
  return {files,tests:['src/a.test.ts'],entities:['Agent Integration']};
}
async function render(goal:NativeGoalProjection|null,selected:GoalSelection,hasPlan=false,evidence={}){
  host=document.createElement('div');
  document.body.append(host);
  root=createRoot(host);
  await act(async()=>root!.render(<NativeGoal goal={goal} selection={selected} sessionId="session-a" root="C:/repo" hasPlan={hasPlan}
    {...evidence}
    todos={[{content:'Inspect code',status:'completed'},{content:'Implement change',status:'in_progress'},
      {content:'Run focused test',status:'pending'}]}/>));
}

beforeEach(()=>{
  localStorage.clear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
});
afterEach(()=>{
  if(root){act(()=>root!.unmount());root=null;}
  host?.remove();
  vi.unstubAllGlobals();
});

it('shows the native Goal and TODOs and retains the opening CodeForest selection',async()=>{
  const goal=projection();
  await render(goal,selection(['src/b.ts','src/a.ts','src/a.ts']));
  expect(host.textContent).toContain('Ship the reviewed change');
  expect(host.textContent).toContain('Active');
  expect(host.textContent).toContain('1 completed · 1 in progress · 1 pending');
  expect(host.textContent).toContain('Code selection captured when this Goal began');
  const stored=readGoalSelection(goalSelectionKey('session-a','goal-1'));
  expect(stored).toMatchObject({files:['src/a.ts','src/b.ts'],repo:'C:/repo'});
  expect(typeof stored?.capturedAt).toBe('number');

  await act(async()=>root!.render(<NativeGoal goal={goal} selection={selection(['src/c.ts'])} sessionId="session-a"
    root="C:/repo" todos={null}/>));
  expect(host.textContent).toContain('current checks differ from this captured selection');
  expect(host.textContent).toContain('src/b.ts');
  expect(host.textContent).toContain('No native TODO items recorded for this Goal.');
});

it('ignores malformed or non-string stored selections',()=>{
  expect(readGoalSelection('missing-key')).toBeNull();
  localStorage.setItem('broken','{');
  expect(readGoalSelection('broken')).toBeNull();
  localStorage.setItem('wrong-shape',JSON.stringify({files:[42],tests:[],entities:[],capturedAt:1}));
  expect(readGoalSelection('wrong-shape')).toBeNull();
  expect(normalizeGoalSelection({files:['z','a','z'],tests:[],entities:[]}).files).toEqual(['a','z']);
});

it('captures the opening plan before the Goal and keeps it when the Goal begins',async()=>{
  const opening=selection(['src/opening.ts']);
  await render(null,opening,true);
  expect(host.querySelector('.cf-native-stages')).toBeNull();
  expect(host.textContent).toContain('Opening Goal scope');
  expect(host.textContent).toContain('Opening Goal scope captured');
  expect(readGoalSelection(planSelectionKey('session-a','C:/repo'))?.files).toEqual(['src/opening.ts']);

  await act(async()=>root!.render(<NativeGoal goal={projection()} selection={selection(['src/later.ts'])} hasPlan
    sessionId="session-a" root="C:/repo" todos={[]}/>));
  expect(host.textContent).toContain('Ship the reviewed change');
  expect(host.textContent).toContain('current checks differ from this captured selection');
  expect(readGoalSelection(goalSelectionKey('session-a','goal-1'))?.files).toEqual(['src/opening.ts']);
});

it('shows the complete native Goal without a nested stage track',async()=>{
  const base=projection();
  const complete={...base,goal:{...base.goal,phase:'complete' as const}};
  await render(complete,selection());
  expect(host.textContent).toContain('Complete');
  expect(host.querySelector('.cf-native-stages')).toBeNull();
});

it('captures the opening plan in standalone CodeForest without a Harness session',async()=>{
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root!.render(<NativeGoal goal={null} selection={selection(['src/standalone.ts'])} hasPlan root="C:/repo"/>));
  expect(host.textContent).toContain('Opening Goal scope captured');
  expect(readGoalSelection(planSelectionKey('local','C:/repo'))?.files).toEqual(['src/standalone.ts']);
});

it('shows working-tree, inspection and verification evidence separately from native TODOs',async()=>{
  await render(projection(),selection(),false,{changedFiles:['src/z.ts','src/a.ts'],inspectedFiles:['src/a.ts'],
    verification:{passed:2,failed:1,stale:1}});
  expect(host.textContent).toContain('Working-tree changes · 2');
  expect(host.textContent).toContain('Inspected through CodeForest · 1');
  expect(host.textContent).toContain('2 passed · 1 failed · 1 stale');
  expect(host.textContent).toContain('observed, not inferred from TODO state');
});

it('retains the opening repository, branch and HEAD when Git state later moves',async()=>{
  const goal=projection();
  await render(goal,selection(),false,{branch:'main',head:'abcdef1234567890'});
  expect(host.textContent).toContain('Opening baseline · C:/repo · branch main · abcdef123456');
  const stored=readGoalSelection(goalSelectionKey('session-a','goal-1'));
  expect(stored).toMatchObject({repo:'C:/repo',branch:'main',head:'abcdef1234567890'});
  await act(async()=>root!.render(<NativeGoal goal={goal} selection={selection()} sessionId="session-a" root="C:/repo"
    branch="feature" head="9999999999999999" todos={[]}/>));
  expect(host.textContent).toContain('branch main');
  expect(host.textContent).not.toContain('branch feature');
  expect(readGoalSelection(goalSelectionKey('session-a','goal-1'))).toMatchObject({branch:'main',head:'abcdef1234567890'});
});

it('shows the native Goal content directly without a nested stage or collapse',async()=>{
  await render(projection(),selection());
  const detail=host.querySelector('details.cf-native-goal-detail');
  expect(detail).toBeNull();
  expect(host.querySelector('.cf-native-stages')).toBeNull();
  expect(host.textContent).toContain('Ship the reviewed change');
  expect(host.textContent).toContain('2 / 10 goal rounds');
});

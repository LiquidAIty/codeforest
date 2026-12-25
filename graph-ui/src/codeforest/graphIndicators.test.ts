// Entity: Relationship Exploration
// Relationship: Verifies that graph captions reflect only their actual worktree state and remain readable in combination.
import {describe,expect,it} from 'vitest';
import type {GraphNode} from './graphModel';
import {nodeIndicators} from './graphIndicators';

const node={id:'file:src/a.ts',name:'a.ts',file:'src/a.ts',kind:'file',label:'File',etype:'file'} as GraphNode;
const state={checked:new Set<string>(),inspected:new Set<string>(),fresh:new Set<string>(),writing:new Set<string>(),reading:new Set<string>(),written:new Set<string>(),newFiles:new Set<string>()};

describe('graph indicators',()=>{
  it('labels active reading, writing and recently completed writes separately',()=>{
    expect(nodeIndicators({...state,reading:new Set(['src/a.ts'])},node)).toEqual([{text:'reading',color:'#8cf4f1'}]);
    expect(nodeIndicators({...state,writing:new Set(['src/a.ts'])},node)).toEqual([{text:'writing',color:'#ffca68'}]);
    expect(nodeIndicators({...state,written:new Set(['src/a.ts'])},node)).toEqual([{text:'written',color:'#81efac'}]);
  });

  it('adds independent state captions without fabricating missing states',()=>{
    expect(nodeIndicators({...state,writing:new Set(['src/a.ts']),reading:new Set(['src/a.ts']),newFiles:new Set(['src/a.ts']),
      checked:new Set(['src/a.ts']),inspected:new Set(['src/a.ts']),fresh:new Set(['src/a.ts']),verification:{[node.id]:'failed'}},node)
      .map(item=>item.text)).toEqual(['writing','failed test','reading','new file','checked','inspected','saved']);
  });

  it('does not attach a file caption to a node without an eligible worktree file',()=>{
    expect(nodeIndicators({...state,writing:new Set(['src/a.ts'])},{...node,file:undefined})).toEqual([]);
  });
});

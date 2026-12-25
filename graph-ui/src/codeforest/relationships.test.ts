// Entity: Relationship Exploration
// Relationship: Checks direction, cycles, multiple anchors, optional references and fixed strength normalization.
// Entity: Verification Impact
// Relationship: Verifies that overlapping failures reach each consumer once and preserve independent test evidence.
import {describe,expect,it} from 'vitest';
import {distances,initialFilters,neighborhood,pathTo,pathways} from './relationships';
import {link,node,type CodeForest} from './graphModel';

const graph:CodeForest={
  nodes:['left','right','base','client','app','orphan','extra'].map(id=>node(
    ['left','right','extra'].includes(id)?'test':'file',id,id,{file:id,entities:['Shared']})),
  links:[
    link('covers','left','base','first association'),link('covers','right','base','second association'),
    link('structural','client','base','import',.8),link('structural','app','client','call',.4),
    link('structural','base','app','cycle',.2),link('covers','extra','app','candidate'),
    link('doc','base','orphan','wiki reference'),
  ],
};
const types=new Set<string>();
describe('file exploration',()=>{
  it('follows consumer to dependency in each direction and never crosses a Wiki reference implicitly',()=>{
    for(const [direction,one] of [['incoming','client'],['outgoing','app']] as const){
      const paths=pathways(graph,direction,false,false,types);
      const walk=distances(paths,new Set(['base']));
      expect(walk.depth.get(one)).toBe(1);
      expect(walk.depth.has('orphan')).toBe(false);
      const shown=neighborhood(paths,walk,{...initialFilters,unrestricted:false,depth:[2,null]})!;
      expect(shown.nodes.has('base')).toBe(true);
      expect(shown.nodes.has(one)).toBe(false);
      expect(shown.nodes.size).toBe(2);
    }
  });
  it('takes minimum distance from checked anchors and includes optional documentation only when enabled',()=>{
    const paths=pathways(graph,'both',false,true,types);
    const walk=distances(paths,new Set(['client','base']));
    expect(walk.depth.get('base')).toBe(0);
    expect(walk.depth.get('app')).toBe(1);
    expect(walk.depth.get('orphan')).toBe(1);
    expect(neighborhood(paths,walk,initialFilters)).toBeNull();
    expect(neighborhood(paths,distances(paths,new Set()),{...initialFilters,unrestricted:false})).toBeNull();
  });
  it('retains two failures, deduplicates overlapping consumers, and attaches regression tests outside structural distances',()=>{
    const paths=pathways(graph,'both',true,true,types,true);
    const walk=distances(paths,new Set(['left','right']));
    expect(Object.fromEntries(walk.depth)).toEqual({left:0,right:0,base:1,client:2,app:3});
    expect(pathTo(walk,'app').map(s=>s.to)).toEqual(['base','client','app']);
    const result=neighborhood(paths,walk,{...initialFilters,mode:'impact',unrestricted:false,impact:[0,null]})!;
    expect(result.implementations.size).toBe(3);
    expect([...result.tests].sort()).toEqual(['extra','left','right']);
    expect(result.direct.size).toBe(1);
    expect(result.nodes.has('orphan')).toBe(false);
    const single=distances(paths,new Set(['right']));
    expect(single.depth.get('app')).toBe(3);
    expect(single.depth.has('left')).toBe(false);
  });
  it('does not renormalize strengths or mutate graph data when the range changes',()=>{
    const paths=pathways(graph,'both',false,false,types);
    const walk=distances(paths,new Set(['base']));
    const s=JSON.stringify(graph);
    const result=neighborhood(paths,walk,{...initialFilters,mode:'strength',strength:[.5,1],unrestricted:false});
    expect(result?.links.size).toBe(1);
    expect(JSON.stringify(graph)).toBe(s);
  });
});

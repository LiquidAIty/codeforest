// Entity: Relationship Exploration
// Relationship: Checks close-view parity, density attenuation, continuity and readable active paths.
import {expect,it} from 'vitest';
import {EdgeExposure,overview} from './edgeExposure';
const a={x:48,y:49},b={x:450,y:460};
it('preserves close-ups and every priority connector',()=>{
  const grid=new EdgeExposure();
  expect(grid.reset(700,700,10)).toBe(false);
  expect(grid.factor(a,b,0)).toBe(1);
  grid.reset(700,700,1);
  for(let i=0;i<800;i++)grid.add(a,b);
  expect(grid.factor(a,b,0,true)).toBe(1);
  expect(grid.factor(a,b,0)).toBeLessThan(.35);
  expect(grid.factor(a,b,1)).toBeGreaterThan(grid.factor(a,b,0));
  expect(grid.factor(a,b,1)).toBeLessThanOrEqual(1);
});
it('responds locally to crowding and resets at every frame',()=>{
  const grid=new EdgeExposure();grid.reset(800,700,3);
  const sparse=grid.factor(a,b,.5);
  for(let i=0;i<400;i++)grid.add(a,b);
  const dense=grid.factor(a,b,.5);
  expect(dense).toBeLessThan(sparse);
  expect(grid.factor({x:550,y:40},{x:620,y:110},.5)).toBeCloseTo(sparse);
  expect(grid.factor({...a,x:47.99},b,.5)).toBeCloseTo(dense,3);
  grid.reset(800,700,3);expect(grid.factor(a,b,.5)).toBeCloseTo(sparse);
});
it('uses a smooth bounded screen-space response',()=>{
  for(let i=0;i<=120;i++){
    const t=i/10;
    expect(overview(t)).toBeGreaterThanOrEqual(overview(t+.001));
    expect(overview(t)-overview(t+.001)).toBeLessThan(.001);
  }
  expect(overview(12)).toBe(0);expect(overview(1)).toBe(1);
});

// @vitest-environment jsdom
// Entity: Agent Integration
// Relationship: Verifies that the CodeForest material painter preserves the host graph renderer.
import {expect,it,vi} from 'vitest';

it('retains the existing host renderer when the workbench loads',async()=>{
  vi.resetModules();
  const host={hostRenderer:true};
  (window as Window & {EngraphisGraph?:unknown}).EngraphisGraph=host;
  const {codeForestMaterial}=await import('./engraphisMaterial');
  expect(typeof codeForestMaterial.paintKnowledgeMaterial).toBe('function');
  expect((window as Window & {EngraphisGraph?:unknown}).EngraphisGraph).toBe(host);
});

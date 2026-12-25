// Entity: Agent Integration
// Relationship: Guards the Cordis injections that keep the DSH session bridge and selection context active.
import {expect,it} from 'vitest';
import {apply,inject} from '../integrations/dsh/src/index';

it('declares every Cordis service the DSH host plugin reads',()=>{
  expect(typeof apply).toBe('function');
  expect(new Set(inject)).toEqual(new Set(['workingDirectory','sessionController','goals']));
});

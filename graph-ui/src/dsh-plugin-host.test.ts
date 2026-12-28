// Entity: Agent Integration
// Relationship: Verifies the host adapter does not start auxiliary services.
import {expect,it} from 'vitest';
import {apply,inject} from '../integrations/dsh/src/index';

it('declares every Cordis service the DSH host plugin reads',()=>{
  expect(typeof apply).toBe('function');
  expect(inject).toEqual([]);
});

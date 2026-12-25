// Entity: Agent Integration
// Relationship: Verifies the handoff carries the locked Goal selection and directs the next agent to query current CodeGraph and CodeGraph evidence.
import {describe,expect,it} from 'vitest';
import {goalHandoffPrompt} from './goalExecution';

describe('Goal handoff prompt',()=>{
  it('contains the locked selection, Goal identity and explicit CodeGraph/CodeGraph instructions',()=>{
    const prompt=goalHandoffPrompt({
      goal:{goal:{id:'goal-7',revision:3,objective:'Repair the parser',phase:'active',maxGoalRounds:8},roundsStarted:1,createdAt:1,updatedAt:2},
      scope:{files:['src/b.ts','src/a.ts'],tests:['src/a.test.ts'],entities:['Parsing']},
      root:'C:/repo',branch:'main',head:'abc123',
    });
    expect(prompt).toContain('Repair the parser');
    expect(prompt).toContain('goal-7 · revision 3 · active');
    expect(prompt).toContain('Parsing');
    expect(prompt).toContain('- src/a.ts\n- src/b.ts');
    expect(prompt).toContain('- src/a.test.ts');
    expect(prompt).toContain('Code Based Memory and CodeGraph MCP tools directly');
    expect(prompt).toContain('do not edit files or Entity groups outside the locked selection');
    expect(prompt).toContain('baseline abc123');
  });
});

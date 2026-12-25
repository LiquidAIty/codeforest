// Entity: Agent Integration
// Relationship: Turns the Goal's locked selection into a bounded handoff prompt without owning Goal state or inventing code context.
import type {GoalSelection,NativeGoalProjection} from './NativeGoal';

export type GoalHandoff = {
  goal?: NativeGoalProjection|null;
  scope: GoalSelection;
  root?:string;
  branch?:string;
  head?:string;
};

const list=(values:readonly string[])=>values.length?[...values].sort().join('\n- '):'none selected';

export function goalHandoffPrompt({goal,scope,root,branch,head}:GoalHandoff):string{
  const objective=goal?.goal.objective||'Define the implementation goal from the selected repository scope.';
  const id=goal?`${goal.goal.id} · revision ${goal.goal.revision} · ${goal.goal.phase}`:'Goal draft';
  return [
    '# Goal handoff',
    '',
    `Goal: ${objective}`,
    `Identity: ${id}`,
    `Repository: ${root||'current workspace'}${branch?' · branch '+branch:''}${head?' · baseline '+head:''}`,
    '',
    '## Locked Goal scope',
    '',
    'Use the Code Based Memory and CodeGraph MCP tools directly before editing. Treat this prompt as scope and intent, not as a current code summary.',
    '',
    '### Entity groups',
    '- '+list(scope.entities),
    '',
    '### Planned files',
    '- '+list(scope.files),
    '',
    '### Planned tests',
    '- '+list(scope.tests),
    '',
    'Expected new files: report any required addition before treating it as approved scope.',
    'Excluded areas: do not edit files or Entity groups outside the locked selection.',
    '',
    '## Required execution',
    '',
    '1. Use Code Based Memory MCP to inspect the selected code: symbols, calls, imports, tests and current source anchors.',
    '2. Use CodeGraph MCP to verify Entity membership, authored relationships and neighbouring files.',
    '3. Read the current source before editing. Report newly discovered dependencies instead of silently widening the Goal.',
    '4. Implement the Goal inside the locked scope and run the planned tests, plus any directly affected tests.',
    '5. Return the actual Git diff, test outcomes and any out-of-scope change for Review. Do not rewrite the Goal snapshot.',
  ].join('\n');
}

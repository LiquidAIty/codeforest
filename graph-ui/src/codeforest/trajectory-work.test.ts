// Entity: Agent Integration
// Relationship: Verifies the CLI projection uses real completed and running Harness tools plus visible assistant progress and reasoning blocks.
import {describe,expect,it} from 'vitest';
import {readTrajectoryWork} from '../../integrations/dsh/src/client/trajectory-work.ts';

describe('Harness CLI trajectory projection', () => {
  it('reads real shell results and running calls',()=>{
    const work=readTrajectoryWork({
      eventNodes:[
        {kind:'assistant',content:[{type:'reasoning',text:'private reasoning'}]},
        {kind:'tool-result',callId:'done-1',name:'pwsh',
          call:{name:'pwsh',argsRaw:JSON.stringify({command:'Get-ChildItem src',description:'List source files'})},
          callTime:1000,time:1500,isError:false,content:[{type:'text',text:'real file output'}]},
      ],
      runningCalls:[{callId:'run-1',phase:'start',name:'pwsh',time:2000,argsRaw:JSON.stringify({command:'npm test',description:'Run the test suite'})}],
    });
    expect(work.available).toBe(true);
    expect(work.active).toBe(1);
    expect(work.commands).toHaveLength(2);
    expect(work.commands[0]).toMatchObject({name:'pwsh',command:'Get-ChildItem src',summary:'List source files',state:'complete',output:'real file output'});
    expect(work.commands[1]).toMatchObject({name:'pwsh',command:'npm test',summary:'Run the test suite',state:'running',output:''});
  });

  it('projects visible assistant text, reasoning and the streaming partial as progress',()=>{
    const work=readTrajectoryWork({
      eventNodes:[
        {kind:'user',seq:1,time:900,content:[{type:'text',text:'Please inspect the parser'}]},
        {kind:'assistant',seq:2,time:1000,blocks:[
          {kind:'reasoning',text:'I will inspect the parser.\nThen check its callers.'},
          {kind:'text',text:'Found two dependencies.'},
        ]},
      ],
      partial:{step:3,blocks:[{kind:'reasoning',text:'Checking the next file…'},{kind:'text',text:'Still working.'}]},
      runningCalls:[],
    });
    expect(work.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({kind:'user',title:'Please inspect the parser'}),
      expect.objectContaining({kind:'reasoning',title:'I will inspect the parser.',text:'Then check its callers.'}),
      expect.objectContaining({kind:'assistant',title:'Found two dependencies.'}),
      expect.objectContaining({kind:'reasoning',title:'Checking the next file…',streaming:true}),
    ]));
  });

  it('is unavailable when the Host has not provided a trajectory',()=>{
    expect(readTrajectoryWork(null)).toEqual({available:false,commands:[],messages:[],active:0});
  });
});

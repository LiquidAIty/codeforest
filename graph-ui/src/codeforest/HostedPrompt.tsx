// Entity: Agent Integration
// Relationship: Hands off an explicit code selection or PromptSpec to the host conversation.
import {useState} from 'react';
import type {RepoInfo} from './api';

type Props = {
  repo:RepoInfo; files:string[]; tests:string[]; entities:string[];
  fileTypes?:string[];cbmNodeTypes?:string[];cbmRelations?:string[];
  onCaptureScope?:()=>void;
  shareContext?:(text:string)=>Promise<void>; draftPrompt?:(text:string)=>Promise<void>;
};

export default function HostedPrompt({repo,files,tests,entities,fileTypes=[],cbmNodeTypes=[],cbmRelations=[],onCaptureScope,shareContext,draftPrompt}:Props) {
  const [objective,setObjective]=useState('');
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState('');
  const context = [
    'CodeForest repository: '+repo.name+(repo.branch?' · '+repo.branch:'')+(repo.head?' · '+repo.head:''),
    ...[['Files',files],['Tests',tests],['Entities',entities],['File types',fileTypes],
      ['CBM node types',cbmNodeTypes],['CBM relationships',cbmRelations]].flatMap(([label,items])=>
      Array.isArray(items)&&items.length?[label+': '+items.join(', ')]:[]),
  ].join('\n');
  async function handoff(action:(text:string)=>Promise<void>, text:string, status:string) {
    setBusy(true);
    setResult('');
    try { await action(text); onCaptureScope?.(); setResult(status); }
    catch(error) { setResult(error instanceof Error?error.message:'Conversation unavailable.'); }
    finally { setBusy(false); }
  }
  return <div className="cf-brief">
    {shareContext&&(files.length>0||tests.length>0||entities.length>0)&&
      <button type="button" className="dg-inline-button" disabled={busy}
        onClick={()=>void handoff(shareContext,context,'Selection added to the conversation.')}>Use selection in chat</button>}
    {draftPrompt&&<details>
      <summary>PromptSpec</summary>
      <form onSubmit={event=>{
        event.preventDefault();
        if(!objective.trim())return;
        void handoff(draftPrompt,'# PromptSpec\n\n'+objective.trim()+'\n\n'+context,'PromptSpec handed to the conversation.');
      }}>
        <textarea aria-label="PromptSpec objective" value={objective} rows={5}
          onChange={event=>setObjective(event.target.value)}/>
        <button type="submit" className="dg-inline-button" disabled={busy||!objective.trim()}>Use PromptSpec in chat</button>
      </form>
    </details>}
    {result&&<small role="status">{result}</small>}
  </div>;
}

// Entity: Source Editing
// Relationship: Edits repository text inside the Inspector in place, keeping Monaco drafts until a revision-checked save succeeds or the operator explicitly discards the draft.
// Entity: Entity Wiki
// Relationship: Edits a single Markdown chapter and optionally shows its live rendered text.
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type * as Monaco from 'monaco-editor';
import {intelligence,language,monaco,post,readFile,releaseHostedMonaco,type TextFile,type Context} from './editorSupport';

type SaveResult=TextFile&{persistence?:{status:'synced'|'failed'|'unavailable';error?:string}};

export default function RepositoryEditor({ctx,file,line,end,preview,onReturn,onEdit,treeRevision=0,readOnly=false,wide=false}:{onReturn:()=>void;onEdit?:()=>void;ctx:Context;file:string;line?:number;end?:number;preview?:(text:string)=>ReactNode;treeRevision?:number;readOnly?:boolean;wide?:boolean}){
  const saving=useRef(false);
  const host=useRef<HTMLDivElement>(null),ed=useRef<Monaco.editor.IStandaloneCodeEditor|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[,setService]=useState('');
  const [size,font]=useState(13),[wrap,toggle]=useState(!!preview);
  const [text,setText]=useState(''),[dirty,mark]=useState(false),[ready,setReady]=useState(false);
  const [,setPersistence]=useState('');
  const [notice,setNotice]=useState('');
  const [split,setSplit]=useState(true);
  const [revision,reload]=useState(0);
  const [external,setExternal]=useState<TextFile|null>(null);
  const live=useRef(ctx);live.current=ctx;
  async function save(close=false){
    if(saving.current)return;
    if(readOnly)return;
    const b=ctx.buffers.get(file);
    if(!b?.dirty){if(close)onReturn();return;}
    saving.current=true;setBusy(true);setError('');setPersistence('');setNotice('');
    try{
      const written=await post<SaveResult>(ctx.view,{action:'save',file,revision:b.file.revision,content:b.model.getValue()});
      if(written.file!==file||!written.revision)throw Error('Save could not be confirmed. Your draft is still open.');
      b.file=written;b.dirty=b.model.getValue().replace(/\r\n?/g,'\n')!==written.content.replace(/\r\n?/g,'\n');
      mark(b.dirty);ctx.dirty();ctx.refreshed();
      if(written.persistence?.status==='synced')setPersistence('Graph synced');
      else if(written.persistence?.status==='failed')setError('File saved to disk, but graph persistence failed: '+(written.persistence.error||'SQLite write failed')+'. The file is safe; graph sync will retry on reconciliation.');
      else if(written.persistence?.status==='unavailable')setError('File saved to disk, but no existing CodeForest SQLite graph store was found for this worktree.');
      if(close&&!b.dirty)onReturn();
    }catch(e){setError((e as Error).message);}finally{saving.current=false;setBusy(false);}
  }
  const saveRef=useRef(save);saveRef.current=save;
  useEffect(()=>{
    let disposed=false,cleanup:(()=>void)|undefined;
    setReady(false);setError('');setService('');
    const existing=ctx.buffers.get(file);
    void Promise.all([monaco(host.current!),existing?.dirty?existing.file:readFile(file,AbortSignal.timeout(30000))]).then(([m,data])=>{
      if(disposed||!host.current)return;
      const uri=m.Uri.from({scheme:'file',path:'/workspace/'+file});
      const model=existing?.model||m.editor.getModel(uri)||m.editor.createModel(data.content,language(file),uri);
      if(existing&&!existing.dirty&&existing.file.revision!==data.revision)model.setValue(data.content);
      const buffer={file:data,model,dirty:existing?.dirty||false};
      ctx.buffers.set(file,buffer);
      const editor=m.editor.create(host.current,{model,readOnly,theme:'forest-glass',automaticLayout:true,
        lineNumbers:'on',lineNumbersMinChars:2,glyphMargin:false,fontSize:size,fontFamily:'Cascadia Code, Consolas, monospace',
        minimap:{enabled:false},scrollbar:{verticalScrollbarSize:6,horizontalScrollbarSize:6,alwaysConsumeMouseWheel:false},
        overviewRulerLanes:0,scrollBeyondLastLine:false,renderLineHighlight:'all',folding:true,wordWrap:wrap?'on':'off',
        autoClosingBrackets:'always',matchBrackets:'always',bracketPairColorization:{enabled:true},
        quickSuggestions:{strings:'on',comments:'on',other:'on'},suggest:{showWords:true},tabSize:2,
        stickyScroll:{enabled:false},fixedOverflowWidgets:false,links:false,contextmenu:true,accessibilitySupport:'auto',
        padding:{top:5,bottom:6}});
      ed.current=editor;editor.focus();
      const release=intelligence(m,ctx,buffer,setService);
      const sync=()=>{
        const value=model.getValue();
        buffer.dirty=value.replace(/\r\n?/g,'\n')!==buffer.file.content.replace(/\r\n?/g,'\n');
        mark(buffer.dirty);if(preview)setText(value);live.current.dirty();
      };
      sync();const changed=model.onDidChangeContent(sync);
      editor.addCommand(m.KeyMod.CtrlCmd|m.KeyCode.KeyS,()=>void saveRef.current());
      setReady(true);
      cleanup=()=>{release();changed.dispose();editor.dispose();ed.current=null;};
    }).catch(e=>{if(!disposed)setError(e.message);});
    return ()=>{disposed=true;cleanup?.();releaseHostedMonaco();};
  },[file,revision]);
  useEffect(()=>{
    if(!ready||!treeRevision)return;
    let disposed=false;
    void readFile(file,AbortSignal.timeout(30000)).then(data=>{
      if(disposed)return;
      const buffer=ctx.buffers.get(file);
      if(!buffer||data.revision===buffer.file.revision)return;
      if(buffer.dirty){setExternal(data);setNotice('');return;}
      const editor=ed.current;
      const position=editor?.getPosition(),top=editor?.getScrollTop()||0,left=editor?.getScrollLeft()||0;
      buffer.model.setValue(data.content);
      buffer.file=data;buffer.dirty=false;
      ctx.dirty();mark(false);setText(data.content);setExternal(null);setError('');
      setNotice('Updated from disk after an external edit.');
      if(editor&&position){editor.setPosition(position);editor.setScrollTop(top);editor.setScrollLeft(left);}
    }).catch(e=>{if(!disposed)setError((e as Error).message);});
    return ()=>{disposed=true;};
  },[treeRevision,file,ready]);
  useEffect(()=>{
    const editor=ed.current,model=editor?.getModel();if(!ready||!line||!model||!editor)return;
    const first=Math.min(model.getLineCount(),Math.max(1,line));
    const last=Math.max(first,Math.min(model.getLineCount(),end||first));
    editor.revealLineInCenter(first);editor.setPosition({lineNumber:first,column:1});
    const decorations=editor.createDecorationsCollection([{range:{startLineNumber:first,endLineNumber:last,startColumn:1,endColumn:model.getLineMaxColumn(last)},options:{isWholeLine:true,className:'cf-definition'}}]);
    return ()=>decorations.clear();
  },[line,end,ready]);
  useEffect(()=>{ed.current?.updateOptions({fontSize:size,wordWrap:wrap?'on':'off'});},[size,wrap,ready]);
  useEffect(()=>{ed.current?.updateOptions({readOnly});},[readOnly,ready]);
  const execute=(name:string)=>{const editor=ed.current;editor?.focus();void editor?.getAction(name)?.run();};
  const model=ctx.buffers.get(file);
  const base=file.split('/').at(-1)||file;
  const returnLabel=busy?'Saving…':dirty&&!readOnly?'Save and Return to Graph':'Return to Graph';
  const leave=()=>{
    if(dirty&&!readOnly)void save(true);
    else onReturn();
  };
  return <section data-film-instrument="" className={'cf-inspector-editor cf-editor'+(wide?' is-wide':'')} aria-label={(readOnly?'Source ':'Edit ')+file}
      onKeyDown={event=>{
        if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();event.stopPropagation();void save();}
      }}>
    <header className="cf-editor-head">
      <span className="cf-editor-title" title={file}>{dirty?'● ':''}{base}{line?':'+line:''}</span>
      {readOnly&&<span className="cf-editor-state" title="AI has the turn on this file. Editing unlocks when the native Goal pauses, stops, completes, or releases this scope.">Read-only</span>}
      {dirty&&!readOnly&&<span className="cf-editor-state">Unsaved</span>}
      {readOnly&&onEdit&&<button type="button" className="cf-editor-edit" onClick={onEdit} title="Edit this file">Edit</button>}
      <details className="cf-editor-menu">
        <summary aria-label="Editor actions" title="Editor actions">⋯</summary>
        <div className="cf-edit-tools" role="group" aria-label="Editor tools">
          <button disabled={!dirty||busy||readOnly} onClick={()=>void save()}>{busy?'Saving…':'Save'}</button>
          <button disabled={!ready} onClick={()=>execute('actions.find')}>Find</button><button disabled={!ready} onClick={()=>execute('editor.action.startFindReplaceAction')}>Replace</button>
          <button disabled={!ready} onClick={()=>execute('editor.action.gotoLine')}>Line</button>
          <button aria-pressed={wrap} onClick={()=>toggle(!wrap)}>Wrap</button>
          <button aria-label="Smaller code" onClick={()=>font(Math.max(10,size-1))}>A−</button>
          <button aria-label="Larger code" onClick={()=>font(Math.min(28,size+1))}>A+</button>
          {preview&&<button aria-pressed={split} onClick={()=>setSplit(!split)}>Preview</button>}
          <a href={'vscode://file/'+(ctx.root+'/'+file).split('/').map(v=>encodeURIComponent(v).replace('%3A',':')).join('/')+':'+(line||1)} title="Open current file in VS Code">VS Code</a>
          {dirty&&<button disabled={busy} onClick={()=>{
            if(!window.confirm('Discard this unsaved draft and reload '+file+' from disk?'))return;
            ed.current?.setModel(null);model?.model.dispose();ctx.buffers.delete(file);ctx.dirty();mark(false);reload(n=>n+1);
          }}>Discard draft</button>}
        </div>
      </details>
      <button type="button" className="cf-editor-back" disabled={busy} onClick={leave} aria-label={returnLabel} title={returnLabel}>←</button>
    </header>
    {error&&<p role="alert" className="dg-error">{error}</p>}
    {notice&&<p role="status" className="cf-amber">{notice}</p>}
    {external&&dirty&&<p role="alert" className="dg-error">File changed on disk while this draft is unsaved. Your draft is preserved. Discard/reload from disk only after reviewing the current file.</p>}
    {!ready&&(error?<button className="dg-inline-button" onClick={()=>reload(n=>n+1)}>Retry opening</button>:<small>Opening editor…</small>)}
    <div className={'cf-edit-split'+(split&&preview?' with-preview':'')}><div ref={host} className="cf-monaco"/>
      {preview&&split&&ready&&<div className="cf-preview-md">{preview(text)}</div>}
    </div>
  </section>;
}

export function SourceReader({ctx,file,line}:{ctx:Context;file:string;line?:number}){
  const [text,setText]=useState<string>(),[error,setError]=useState(''),[attempt,retry]=useState(0);
  const pre=useRef<HTMLPreElement>(null);
  const revision=ctx.buffers.get(file)?.file.revision;
  useEffect(()=>{
    const abort=new AbortController();
    const draft=ctx.buffers.get(file);
    setText(draft?.file.content);setError('');
    if(draft?.dirty)setText(draft.model.getValue());
    else void readFile(file,AbortSignal.any([abort.signal,AbortSignal.timeout(30000)]))
      .then(data=>{if(!abort.signal.aborted)setText(data.content);})
      .catch(e=>{if(!abort.signal.aborted)setError(e.name==='TimeoutError'?'Source request timed out.':e.message);});
    return ()=>abort.abort();
  },[file,attempt,ctx.buffers,revision]);
  useEffect(()=>{if(pre.current&&line)pre.current.scrollTop=Math.max(0,line-3)*18;},[line,text]);
  return <section><strong className="cf-path">{file}</strong>
    {error?<p role="alert">{error} <button className="dg-inline-button" onClick={()=>retry(v=>v+1)}>Retry</button></p>:
      text===undefined?<small>Reading file…</small>:<pre className="cf-code-read" ref={pre} tabIndex={0}>{text}</pre>}
  </section>;
}

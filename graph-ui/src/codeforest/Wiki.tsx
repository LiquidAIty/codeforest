// Entity: Entity Wiki
// Relationship: Navigates Entity chapters, retries failed Markdown reads and opens linked files and tests.
import {useEffect,useMemo,useRef,useState} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {apiUrl,enc,workspaceHost} from './api';
import {type Context,readFile,resolveLink,post} from './editorSupport';
import type {Inventory} from './repositoryGraph';

type Props={ctx:Context;inventory:Inventory;file?:string;checked:Set<string>;selected:Set<string>;edit?:(file:string)=>void};
type Chapter=Inventory['documents'][number];
const label=(d:Chapter)=>d.title||d.file.split('/').pop();
const markdown=(f:string)=>/\.(?:mdx?|markdown|wiki)$/i.test(f);
const index=(d:Chapter)=>/^docs\/entities\/index\.md$/i.test(d.file);
const headingId=(text:string)=>text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu,'').replace(/\s+/g,'-');

export function Markdown({file,text,ctx}:{file:string;text:string;ctx:Context}){
  const block=useRef<HTMLElement>(null);
  const names=ctx.projection.bundle.entities;
  const resolve=(url:string)=>{
    const f=resolveLink(file,url);
    if(ctx.projection.byPath.has(f))return f;
    return names.find(n=>n.name===url)?.page||'';
  };
  return <article ref={block} className="cf-prose">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
      a:({href='',children})=>{
        if(/^https?:\/\//i.test(href))return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
        const target=resolve(href);
        if(href.startsWith('#'))return <a href={href} onClick={event=>{
          event.preventDefault();Array.from(block.current?.querySelectorAll('h1,h2,h3,h4,h5,h6')||[]).find(h=>headingId(h.textContent||'')===href.slice(1))?.scrollIntoView({block:'start'});
        }}>{children}</a>;
        if(!target)return <span className="cf-amber" title={'Unresolved reference · '+href}>{children}</span>;
        return <a title={target} href={'#'+enc(target)} onClick={event=>{event.preventDefault();ctx.open(target,Number(href.match(/#L(\d+)/)?.[1])||undefined);}}>{children}</a>;
      },
      img:({src,alt})=>{
        const path=typeof src==='string'?resolveLink(file,src):'';
        return !workspaceHost()&&path&&/\.(png|jpe?g|webp|gif)$/i.test(path)?<img loading="lazy" alt={alt||''} src={apiUrl('/api/codeforest/image?file='+enc(path))}/>:<span>{alt||'Image'}</span>;
      }
    }}>{text}</ReactMarkdown>
  </article>;
}

export default function Wiki({ctx,inventory,file,checked,selected,edit}:Props){
  const documents=inventory.documents;
  const all=useMemo(()=>{
    const order=new Map<string,number>();
    const nav=documents.filter(d=>index(d)||/^(?:docs\/)?(?:index|readme|summary)\.md$/i.test(d.file)).sort((a,b)=>Number(index(b))-Number(index(a)));
    for(const doc of nav)for(const link of doc.links)if(!order.has(link.target))order.set(link.target,order.size);
    return documents.filter(d=>markdown(d.file)).sort((a,b)=>(order.get(a.file)??Infinity)-(order.get(b.file)??Infinity)
      ||(label(a)||'').localeCompare(label(b)||'',undefined,{numeric:true}));
  },[documents]);
  const pages=all.filter(d=>d.file.startsWith('docs/entities/')&&!index(d));
  const entity=inventory.summaries.find(e=>e.name===ctx.projection.byId.get('file:'+file)?.name);
  const source=ctx.projection.byId.get('file:'+file);
  const page=all.find(d=>d.file===file)||pages.find(d=>d.entities.some(e=>source?.entities?.includes(e)))||pages[0]||all[0];
  const [mode,setMode]=useState<'Page'|'Book'>('Page');
  const [scope,setScope]=useState(pages.length?'Entities':'Documents');
  const [current,setCurrent]=useState(page?.file||'');
  const [texts,updateTexts]=useState<Record<string,string>>({});
  const [query,search]=useState(''),[font,size]=useState(14),[problem,error]=useState('');
  const [name,newName]=useState(entity?.name||'');
  const [batch,load]=useState(6);
  const [readErrors,fail]=useState<Record<string,string>>({});
  const [attempt,retry]=useState(0);
  const reader=useRef<HTMLDivElement>(null);
  const byFile=useMemo(()=>new Map(all.map(d=>[d.file,d])),[all]);
  const ordered=scope==='Entities'?pages:scope==='Selected Entities'?pages.filter(d=>d.entities.some(e=>selected.has(e))):
    scope==='Checked'?all.filter(d=>checked.has(d.file)):scope==='Skills'?all.filter(d=>d.kind==='skill'):
    scope==='Related'?all.filter(d=>d.file===file||d.entities.some(e=>source?.entities?.includes(e))||d.links.some(l=>l.target===file)):
    scope==='Documents'?all:pages.filter(d=>d.title===scope);
  const list=mode==='Book'?ordered:page?[page]:[];
  const stack=mode==='Book'?ordered:pages.some(d=>d.file===page?.file)?pages:all;
  const position=stack.findIndex(d=>d.file===current);
  const selectedDoc=mode==='Book'?(byFile.get(current)||ordered[0]):page;
  const requested=list.slice(0,query?list.length:batch).map(d=>d.file);
  const key=requested.map(f=>f+'\0'+(ctx.buffers.get(f)?.file.revision||'')).join('\n');
  useEffect(()=>{
    let live=true;
    const controller=new AbortController();
    fail({});
    async function read(){
      for(const f of requested){
        if(!live)return;
        if(texts[f]!==undefined&&mode==='Book'&&!ctx.buffers.has(f))continue;
        try{const v=await readFile(f,AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]));if(live)updateTexts(prev=>({...prev,[f]:v.content}));}
        catch(e){if(live)fail(old=>({...old,[f]:(e as Error).name==='TimeoutError'?'Document request timed out.':(e as Error).message}));}
      }
    }
    void read();
    return ()=>{live=false;controller.abort();};
  },[key,mode,inventory,attempt]);

  useEffect(()=>{
    if(mode==='Book'&&current){
      const target=reader.current?.querySelector<HTMLElement>('[data-chapter="'+CSS.escape(current)+'"]');
      target?.scrollIntoView({block:'start'});
    }
  },[mode,scope]);
  function jump(i:number){
    const d=stack[i];if(!d)return;
    if(mode!=='Book'){ctx.open(d.file);return;}
    load(n=>Math.max(n,i+4));setCurrent(d.file);
    requestAnimationFrame(()=>reader.current?.querySelector<HTMLElement>('[data-chapter="'+CSS.escape(d.file)+'"]')?.scrollIntoView({block:'start'}));
  }
  function setBook(v:string){
    setScope(v);load(6);setCurrent('');
  }
  const textFor=(f:string)=>ctx.buffers.get(f)?.dirty?ctx.buffers.get(f)!.model.getValue():texts[f]??ctx.buffers.get(f)?.file.content;
  const rendered=mode==='Book'?list.slice(0,query?list.length:batch):list;
  const needle=query.trim().toLocaleLowerCase();
  const hits=needle?rendered.flatMap(d=>(textFor(d.file)||'').split('\n').flatMap((line,i)=>
    line.toLocaleLowerCase().includes(needle)?[{file:d.file,line:i+1,text:line}]:[])):[];
  const related=page?inventory.bundle.entities.find(e=>e.page===page.file):undefined;
  return <section className="cf-wiki">
    <div className="cf-edit-tools cf-wiki-modes" role="group" aria-label="Wiki mode">
      {(['Page','Book'] as const).map(v=><button key={v} aria-pressed={mode===v}
        onClick={()=>{
          if(mode==='Book'&&v==='Page'&&selectedDoc&&selectedDoc.file!==page?.file){ctx.open(selectedDoc.file);return;}
          setMode(v);if(v==='Book'){const idx=ordered.findIndex(d=>d.file===page?.file);load(Math.max(idx+3,6));}
        }}>{v}</button>)}

        <button aria-label="Previous chapter" disabled={position<=0} onClick={()=>jump(position-1)}>←</button>
        <button aria-label="Next chapter" disabled={position+1>=stack.length} onClick={()=>jump(position+1)}>→</button>
        <button aria-label="Smaller text" onClick={()=>size(Math.max(11,font-1))}>A−</button>
        <button aria-label="Larger text" onClick={()=>size(Math.min(24,font+1))}>A+</button>
    </div>
    {problem&&<p className="dg-error" role="alert">{problem}</p>}
    {mode==='Book'&&<div className="cf-line">
      <select aria-label="Book contents" value={scope} onChange={e=>setBook(e.target.value)}>
        {['Entities','Selected Entities','Related','Documents','Checked','Skills'].map(n=><option key={n}>{n}</option>)}
        <optgroup label="Feature">{pages.map(d=><option key={d.file}>{d.title}</option>)}</optgroup>
      </select><small>{list.length} chapters</small></div>}
    <div className="cf-line">
      <select aria-label="Jump to document" value={selectedDoc?.file||''} onChange={e=>jump(stack.findIndex(d=>d.file===e.target.value))}>
        {stack.map(d=><option key={d.file} value={d.file}>{label(d)}</option>)}</select>
      <input className="cf-search" aria-label="Search Wiki" type="search" placeholder="Search" value={query} onChange={e=>search(e.target.value)}/>
    </div>
    {needle&&<details open><summary>{hits.length} matching lines</summary>
      {hits.slice(0,80).map(h=><button key={h.file+h.line} className="cf-path dg-inline-button" onClick={()=>jump(stack.findIndex(d=>d.file===h.file))}>{label(byFile.get(h.file)!)} · {h.line} · {h.text.slice(0,120)}</button>)}</details>}
    {!list.length&&<small>No matching Markdown files.</small>}
      <div className="cf-reader" ref={reader} style={{fontSize:font}} onScroll={e=>{
        if(mode!=='Book')return;
        const host=e.currentTarget;
        if(host.scrollHeight-host.scrollTop-host.clientHeight<220&&batch<list.length)load(n=>n+5);
        const next=Array.from(host.querySelectorAll<HTMLElement>('[data-chapter]')).find(n=>n.getBoundingClientRect().bottom>host.getBoundingClientRect().top+16);
        if(next)setCurrent(next.dataset.chapter||'');
      }}>
        {rendered.map(d=>{
          const text=textFor(d.file);
          const headings=Array.from((text||'').matchAll(/^#{1,6}\s+(.+)$/gm));
          return <section data-chapter={d.file} key={d.file} className="cf-chapter">
            <div className="cf-edit-tools"><button title="Focus document" className="cf-edit-path" onClick={()=>ctx.open(d.file)}>{d.file}</button>
              {mode==='Book'&&edit&&<button onClick={()=>edit(d.file)}>Edit chapter</button>}</div>
            {headings.length>1&&<details><summary>Contents</summary>{headings.map((h,i)=><button key={i} className="dg-inline-button cf-path"
              onClick={e=>e.currentTarget.closest('.cf-chapter')?.querySelectorAll('article :is(h1,h2,h3,h4,h5,h6)')[i]?.scrollIntoView({block:'start'})}>{h[1]}</button>)}</details>}
            {readErrors[d.file]&&<p role="alert">{readErrors[d.file]} <button className="dg-inline-button" onClick={()=>retry(n=>n+1)}>Retry</button></p>}
            {text!==undefined?<Markdown ctx={ctx} file={d.file} text={text}/>:!readErrors[d.file]&&<small role="status">Opening {label(d)}…</small>}
          </section>;
        })}
        {mode==='Book'&&rendered.length<list.length&&<button className="dg-inline-button" onClick={()=>load(n=>n+6)}>More chapters</button>}
        {mode==='Page'&&related&&([['Implementation',related.code],['Tests',related.tests],['Related documents',related.docs.filter(d=>d.file!==page.file)]] as const).map(([title,files])=>
          files.length>0&&<details key={title}><summary>{title} · {files.length}</summary>
          {files.map(d=><button key={d.file} title={d.file} className="dg-inline-button cf-path" onClick={()=>ctx.open(d.file)}>{d.file}</button>)}</details>)}
      </div>
    {edit&&<details><summary>New Entity page</summary>
      <form className="cf-line" onSubmit={e=>{e.preventDefault();error('');
        void post<{file:string}>(ctx.view,{action:'create',name}).then(v=>ctx.refreshed(v.file)).catch(e=>error(e.message));}}>
        <input aria-label="New Entity name" placeholder="Feature name" required value={name} onChange={e=>newName(e.target.value)}/>
        <button className="dg-inline-button">Create</button>
      </form>
    </details>}
  </section>;
}

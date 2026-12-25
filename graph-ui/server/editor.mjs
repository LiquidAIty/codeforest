// Entity: Source Editing
// Relationship: Reads complete eligible text, detects conflicts and preserves the original encoding and line endings on explicit saves.
// Entity: Entity Wiki
// Relationship: Creates one validated repository Markdown page and resolves safe local images.
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {knowledge,privatePath} from './knowledge.mjs';

function checked(root,file){
  if(!file||typeof file!=='string'||file.includes('\\')||file.includes(':')||file.startsWith('/')||
      file.split('/').some(s=>!s||s==='.'||s==='..'||s.toLowerCase()==='.git')||privatePath(file))throw Error('Invalid or excluded path.');
  const base=fs.realpathSync.native(root);
  let abs=base;
  for(const part of file.split('/')){
    abs=path.join(abs,part);
    if(fs.lstatSync(abs,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('Links cannot be edited.');
  }
  if(!abs.startsWith(base+path.sep))throw Error('Outside the repository.');
  return abs;
}
function accepted(root,file){
  const abs=checked(root,file);
  if(!knowledge(root).inventory.some(f=>f.file===file))throw Error('Excluded or unavailable file.');
  const stat=fs.lstatSync(abs);
  if(!stat.isFile()||stat.size>2_000_000||stat.nlink!==1)throw Error('Only regular repository text up to 2 MB is editable.');
  return abs;
}
function decode(bytes){
  const mark=bytes.subarray(0,3).toString('hex');
  const encoding=mark.startsWith('fffe')?'utf-16le':mark.startsWith('feff')?'utf-16be':'utf-8';
  const bom=encoding!=='utf-8'||mark==='efbbbf';
  const content=new TextDecoder(encoding,{fatal:true}).decode(bytes);
  if(content.includes('\0'))throw Error('Binary content.');
  return {content,encoding,bom,revision:createHash('sha256').update(bytes).digest('hex')};
}
export function readEditor(root,file){
  const data=decode(fs.readFileSync(accepted(root,file)));
  return {file,...data};
}
function encode(previous,value){
  if(typeof value!=='string'||value.includes('\0'))throw Error('Invalid text.');
  const original=previous.content.match(/\r\n|\r|\n/g)||[];
  let line=0;
  const text=value.replace(/\r\n|\r|\n/g,()=>original[line++]||original.at(-1)||'\n');
  const bytes=Buffer.from((previous.bom?'\uFEFF':'')+text,previous.encoding==='utf-8'?'utf8':'utf16le');
  if(bytes.length>2_000_000)throw Error('This file exceeds 2 MB.');
  if(previous.encoding==='utf-16be')bytes.swap16();
  if(decode(bytes).content!==text)throw Error('Cannot preserve text encoding.');
  return bytes;
}
export function saveEditor(root,{file,revision,content}){
  const abs=accepted(root,file),previous=readEditor(root,file);
  const conflict='File changed on disk. Your draft is still open. Review the current file before saving.';
  if(!revision||previous.revision!==revision)throw Error(conflict);
  const bytes=encode(previous,content);
  const tmp=path.join(path.dirname(abs),'.codeforest-'+randomUUID()+'.tmp');
  const stat=fs.statSync(abs);
  if(!(stat.mode&0o222))throw Error('Read-only file.');
  try{
    fs.writeFileSync(tmp,bytes,{flag:'wx',mode:stat.mode&0o777});
    if(readEditor(root,file).revision!==revision)throw Error(conflict);
    fs.renameSync(tmp,abs);
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
  return {file,...decode(bytes)};
}
function ignored(root,file){
  const policy=path.join(root,'.cbmignore');
  if(fs.lstatSync(policy,{throwIfNoEntry:false})?.isSymbolicLink())return true;
  try{
    execFileSync('git',['-C',root,...(fs.existsSync(policy)?['-c','core.excludesFile='+policy]:[]),'check-ignore','--quiet','--no-index','--',file],{windowsHide:true,stdio:'ignore'});
    return true;
  }catch(e){return e.status!==1;}
}
export function createPage(root,raw){
  const name=String(raw||'').normalize('NFC').trim().replace(/\s+/g,' ');
  if(!/^[\p{L}\p{N}][\p{L}\p{N} _+&.()-]{0,89}$/u.test(name))throw Error('Use a short feature name without slashes.');
  const slug=name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/-+$/,'');
  const file='docs/entities/'+slug+'.md',abs=checked(root,file);
  if(/^(?:index|con|prn|aux|nul|com\d|lpt\d)$/i.test(slug)||ignored(root,file))throw Error('Reserved or ignored page path.');
  const data=knowledge(root,true);
  const key=name.toLowerCase();
  if(data.entities.some(e=>e.name.toLowerCase()===key&&(e.name!==name||e.page))||
     [...data.docs.values()].some(d=>d.file.startsWith('docs/entities/')&&d.title?.toLowerCase()===key)||fs.existsSync(abs))throw Error('This Entity already has a page or a conflicting name.');
  const entity=data.entities.find(e=>e.name===name);
  const sections=[['Implementation',entity?.code],['Tests',entity?.tests]].filter(([,list])=>list?.length)
    .map(([heading,list])=>'## '+heading+'\n\n'+list.map(v=>'- ['+v.file+'](../../'+v.file.split('/').map(encodeURIComponent).join('/')+')').join('\n'));
  fs.mkdirSync(path.dirname(abs),{recursive:true});
  fs.writeFileSync(checked(root,file),'# '+name+'\n\n'+sections.join('\n\n')+'\n',{flag:'wx'});
  return {file};
}
export function readImage(root,file){
  const abs=checked(root,file);
  const mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'}[path.extname(file).toLowerCase()];
  const info=fs.lstatSync(abs);
  if(!mime||!info.isFile()||info.nlink!==1||info.size>4_000_000||ignored(root,file))throw Error('Image unavailable.');
  return {mime,bytes:fs.readFileSync(abs)};
}

export async function analyzePython(root,{file,text,line,column,action}){
  accepted(root,file);
  if(!/\.pyi?$/i.test(file)||typeof text!=='string'||text.length>450000||!Number.isInteger(line)||!Number.isInteger(column))
    throw Error('Invalid Python selection.');
  return await new Promise(resolve=>{
    const child=spawn('python',['-I','-B',fileURLToPath(new URL('./python-intelligence.py',import.meta.url))],
      {windowsHide:true,cwd:fileURLToPath(new URL('..',import.meta.url)),stdio:['pipe','pipe','ignore']});
    let output='';
    const failed=()=>resolve({available:false,items:[]});
    const timer=setTimeout(()=>{child.kill();failed();},30000);
    child.stdout.setEncoding('utf8').on('data',chunk=>{output+=chunk;});
    child.on('error',failed);
    child.stdin.on('error',failed);
    child.once('close',()=>{
      clearTimeout(timer);
      try{
        const data=JSON.parse(output);
        const allowed=new Set(knowledge(root).inventory.map(f=>f.file));
        data.items=data.items.filter(i=>!i.file||allowed.has(i.file));resolve(data);
      }catch{failed();}
    });
    child.stdin.end(JSON.stringify({root,file,text,line,column,action}));
  });
}

// Entity: Change Review
// Relationship: Compares changed paths against a Git baseline and applies worktree exclusions without blocking the workspace during polling.
import { execFileSync,execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { privatePath } from './knowledge.mjs';

const MAX_BUFFER = 32 * 1024 * 1024;
const exclusions=new Map();
const DIFF_LIMIT = 200_000;

function isInside(root, target) {
  const rel = target.replace(/\\/g, '/');
  return rel && !rel.startsWith('/') && !/^[A-Za-z]:/.test(rel) && !rel.split('/').includes('..');
}

function fileStamp(file) {
  const stat = fs.lstatSync(file);
  const hash = createHash('sha256');
  if (stat.isSymbolicLink()) hash.update(fs.readlinkSync(file));
  else if (stat.isFile()) {
    const descriptor = fs.openSync(file, 'r');
    const buffer = Buffer.allocUnsafe(128 * 1024);
    try {
      let length;
      while ((length = fs.readSync(descriptor, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, length));
    } finally { fs.closeSync(descriptor); }
  } else hash.update(`${stat.size}`);
  return `${stat.mode & 0o777}:${hash.digest('hex')}`;
}

export function runGit(root, args, { timeout = 15000, allowFailure = false, input } = {}) {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8', timeout, maxBuffer: MAX_BUFFER, windowsHide: true,
      stdio: input === undefined ? ['ignore','pipe','pipe'] : ['pipe','pipe','pipe'],
      ...(input === undefined ? {} : { input }),
    }).replace(/\r\n/g, '\n');
  } catch (error) {
    if (allowFailure) return String(error?.stdout || '');
    const detail = String(error?.stderr || error?.message || error).trim().split('\n')[0];
    throw new Error(`git ${args[0] || ''} failed: ${detail}`);
  }
}

function firstLine(root, args) {
  return runGit(root, args, { allowFailure: true }).trim();
}

const statusArgs=['--no-optional-locks','status','--porcelain=v1','-z','-b','--untracked-files=all','--','.',':(exclude).codeforest'];
const polling=new Map();
function ignoreArgs(root){
  return ['-c',`core.excludesFile=${path.join(root,'.cbmignore').replaceAll('\\','/')}`,'check-ignore','--no-index','--stdin','-z'];
}
// Scope ignore checks to the paths Git actually reported. A repository can have
// millions of unrelated files, including untracked dependency directories.
function revisionPolicy(root,raw,head){
  const policy=fs.lstatSync(path.join(root,'.cbmignore'),{throwIfNoEntry:false});
  if(!policy?.isFile())return {};
  const mtime=policy.mtimeMs,cache=exclusions.get(root);
  if(cache&&cache.raw===raw&&cache.head===head&&cache.mtime===mtime)return cache;
  const lines=raw.split('\0').filter(Boolean),paths=[],untracked=[];
  for(let i=lines[0]?.startsWith('## ')?1:0;i<lines.length;i++){
    const code=lines[i].slice(0,2),file=lines[i].slice(3);
    if(code==='??')untracked.push(file);
    else{
      paths.push(file);
      if(/[RC]/.test(code))paths.push(lines[++i]);
    }
  }
  return {raw,head,mtime,paths,untracked,ready:false};
}

function ignoreFiles(policy){
  return policy.ready===false?[...new Set([...policy.paths,...policy.untracked])]:[];
}

function savePolicy(root,policy,matches=''){
  if(policy.ready!==false)return policy;
  if(fs.lstatSync(path.join(root,'.cbmignore'),{throwIfNoEntry:false})?.mtimeMs!==policy.mtime)throw Error('Ignore policy changed. Retry Git review.');
  const matched=new Set(matches.split('\0').filter(Boolean));
  policy.ignored=new Set(policy.paths.filter(file=>matched.has(file)));
  policy.others=new Set(policy.untracked.filter(file=>!matched.has(file)));
  delete policy.paths;
  delete policy.untracked;
  policy.ready=true;
  exclusions.set(root,policy);
  return policy;
}

async function readStatus(root){
  const git=(args,unborn=false,input=null)=>new Promise((resolve,reject)=>{
    const child=execFile('git',['-C',root,...args],{
      encoding:'utf8',windowsHide:true,maxBuffer:MAX_BUFFER,timeout:45000,
    },(error,raw)=>{
      if(error&&!(unborn&&error.code===1)&&!(input!==null&&error.code===1))reject(Error(error.killed?'Git timed out. Retry when the checkout is idle.':'Git review unavailable.'));
      else resolve(raw);
    });
    if(input!==null)child.stdin.end(input);
  });
  const [raw,revision]=await Promise.all([git(statusArgs),git(['rev-parse','--verify','--quiet','HEAD'],true)]);
  const head=revision.trim(),policy=revisionPolicy(root,raw,head);
  const files=ignoreFiles(policy);
  savePolicy(root,policy,files.length?await git(ignoreArgs(root),false,files.join('\0')+'\0'):'');
  return gitStatus(root,true,raw,head,policy);
}

export function pollStatus(root){
  if(!polling.has(root))polling.set(root,readStatus(root).finally(()=>polling.delete(root)));
  return polling.get(root);
}
export function gitStatus(root, quick = false, raw = runGit(root,statusArgs), historical, prepared) {
  const lines = raw.split('\0').filter(Boolean);
  let branch = '';
  let upstream = '';
  let ahead = 0;
  let behind = 0;
  let headerIndex = 0;
  if (lines[0]?.startsWith('## ')) {
    const header = lines[0].slice(3);
    const track = header.match(/^(.+?)(?:\.\.\.(\S+))?(?:\s+\[(.+)\])?$/);
    branch = track?.[1] || header;
    upstream = track?.[2] || '';
    for (const part of (track?.[3] || '').split(',')) {
      const value = part.trim().match(/^(ahead|behind) (\d+)$/);
      if (value?.[1] === 'ahead') ahead = Number(value[2]);
      if (value?.[1] === 'behind') behind = Number(value[2]);
    }
    headerIndex = 1;
  }
  const entries = [];
  // Include HEAD for staged deletions, which have already left the index.
  const head=historical??firstLine(root,['rev-parse','--verify','HEAD']);
  let policy=prepared||revisionPolicy(root,raw,head);
  if(policy.ready===false){
    const files=ignoreFiles(policy);
    savePolicy(root,policy,files.length?runGit(root,ignoreArgs(root),{input:files.join('\0')+'\0',allowFailure:true}):'');
  }
  const {ignored,others}=policy;
  const realRoot=fs.realpathSync.native(root);
  const hidden=file=>privatePath(file)||ignored?.has(file)||file.split('/').some(part=>part.startsWith('.codeforest'));
  let excluded=0;
  for (let i = headerIndex; i < lines.length; i++) {
    const code = lines[i].slice(0, 2);
    const file = lines[i].slice(3);
    const from = /[RC]/.test(code) ? lines[++i] : undefined;
    if(hidden(file)||from&&hidden(from)||code==='??'&&others&&!others.has(file)){excluded++;continue;}
    const absolute = path.join(root, file);
    let stamp = 'missing';
    try {
      const stat = fs.lstatSync(absolute);
      if(stat.isSymbolicLink()||stat.nlink!==1||!stat.isFile()||!fs.realpathSync.native(absolute).startsWith(realRoot+path.sep)){excluded++;continue;}
      stamp = quick || stat.size > 4 * 1024 * 1024 ? [stat.size, stat.mtimeMs, stat.mode].join(':') : fileStamp(absolute);
    } catch { /* deleted in the worktree */ }
    entries.push({ code, path: file, ...(from ? {from} : {}), index: code[0], worktree: code[1],
      staged: code[0] !== ' ' && code[0] !== '?', untracked: code === '??', deleted: code.includes('D'), stamp });
  }
  return {
    root,
    branch: branch || '(detached)',
    upstream, ahead, behind,
    head, excluded, total:entries.length+excluded,
    headSubject: quick ? '' : firstLine(root, ['log', '-1', '--format=%s']),
    remote: quick ? '' : firstLine(root, ['remote', 'get-url', 'origin']),
    entries,
    clean: entries.length+excluded === 0,
  };
}

export function gitDiff(root, requestedPath = '',status=gitStatus(root,true)) {
  const entry=status.entries.find(e=>e.path===requestedPath);
  if(!requestedPath || !entry)throw new Error('Select an eligible changed file.');
  if (requestedPath && !isInside(root, requestedPath)) throw new Error('invalid_path');
  const revision = status.base ?? status.head;
  const args = ['--literal-pathspecs','diff', '--no-ext-diff','--no-textconv','--no-color', '--unified=3', ...(revision?[revision]:['--cached']), '--'];
  args.push(requestedPath);
  if(entry.from)args.push(entry.from);
  let text = runGit(root, args, { allowFailure: true });
  if (!text && entry.staged && revision)text=runGit(root,[...args.slice(0,2),'--cached',...args.slice(2)],{allowFailure:true});
  if (entry.untracked && !text) {
    const target=path.join(root,requestedPath);
    const stat=fs.lstatSync(target);
    if(stat.isFile()&&stat.size<=2000000&&fs.realpathSync(target).startsWith(fs.realpathSync(root)+path.sep))
      text=runGit(root,['diff','--no-index','--no-color','--no-ext-diff','--no-textconv','--','/dev/null',requestedPath],{allowFailure:true});
  }
  const truncated = text.length > DIFF_LIMIT;
  return { path: requestedPath || '(all)', diff: truncated ? text.slice(0, DIFF_LIMIT) : text, truncated };
}

export function gitLog(root, limit = 10) {
  const count = Math.max(1, Math.min(50, Number(limit) || 10));
  const raw = runGit(root, ['log', `-${count}`, '--date=iso-strict', '--pretty=format:%H%x09%ad%x09%s'], { allowFailure: true });
  return raw.split('\n').filter(Boolean).map(line => {
    const [hash, date, ...subject] = line.split('\t');
    return { hash, date, subject: subject.join('\t') };
  });
}

function globRegex(pattern) {
  const clean = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
  let out = '^';
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '*' && clean[i + 1] === '*') {
      out += '.*'; i += 1;
      if (clean[i + 1] === '/') i += 1;
    } else if (ch === '*') out += '[^/]*';
    else if (ch === '?') out += '[^/]';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(out + '$');
}

function allowedBy(path, allowedPaths) {
  if (!Array.isArray(allowedPaths) || allowedPaths.length === 0) return true;
  return allowedPaths.some(pattern => {
    const clean = String(pattern).replace(/\\/g, '/').trim();
    if (!clean) return false;
    if (clean.endsWith('/')) return path.startsWith(clean) || path === clean.slice(0, -1);
    if (!clean.includes('*') && !clean.includes('?')) return path === clean || path.startsWith(clean + '/');
    return globRegex(clean).test(path);
  });
}

const TEST_FILE = /(^|\/)((test_[^/]+\.py)|([^/]+\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)))$/;
const ASSERTION = /^\s*[-+].*(expect\s*\(|\bassert\w*\s*\(|\bassert\.|pytest\.raises)/;

/**
 * Review the actual working tree against declared authorized paths. This is structural,
 * deterministic evidence: scope expansion, deletions, untracked files, and weakened tests.
 */
export function reviewChange(root, allowedPaths = []) {
  const status = gitStatus(root);
  const paths = status.entries.map(entry => entry.path);
  const outsideAllowed = allowedPaths.length ? paths.filter(path => !allowedBy(path, allowedPaths)) : [];
  const deletions = status.entries.filter(entry => entry.deleted).map(entry => entry.path);
  const untracked = status.entries.filter(entry => entry.untracked).map(entry => entry.path);
  const testChanges = [];
  const flags = [];
  for (const path of paths) {
    if (!TEST_FILE.test(path)) continue;
    const diff = gitDiff(root, path,status).diff;
    const removed = diff.split('\n').filter(line => line.startsWith('-') && !line.startsWith('---') && ASSERTION.test(line)).length;
    const added = diff.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++') && ASSERTION.test(line)).length;
    testChanges.push({ path, removedAssertions: removed, addedAssertions: added });
    if (removed > added) flags.push({ kind: 'test-assertions-weakened', path, detail: `${removed} assertion-like lines removed, ${added} added` });
    if (status.entries.find(entry => entry.path === path)?.deleted) flags.push({ kind: 'test-file-deleted', path, detail: 'test file deleted' });
  }
  if (outsideAllowed.length) flags.push({ kind: 'scope-expanded', path: outsideAllowed.join(', '), detail: 'changed paths are outside the allowed list' });
  if (deletions.length) flags.push({ kind: 'files-deleted', path: deletions.join(', '), detail: 'tracked files deleted' });
  if (untracked.length) flags.push({ kind: 'untracked-files', path: untracked.join(', '), detail: 'untracked files are not in the reviewed checkpoint yet' });
  return {
    root, branch: status.branch, head: status.head,
    allowedPaths: Array.isArray(allowedPaths) ? allowedPaths : [],
    changedPaths: paths, outsideAllowed, deletions, untracked, testChanges,
    flags, ok: flags.length === 0,
  };
}

export function resolveCommit(root,requested){
  if(!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(requested))throw Error('Select a commit from this repository.');
  const hash=firstLine(root,['rev-parse','--verify','--end-of-options',requested+'^{commit}']);
  if(hash!==requested)throw Error('Baseline is unavailable in this repository.');
  return hash;
}

export function gitRefs(root){
  const rows=runGit(root,['for-each-ref','--format=%(objectname)%09%(refname:short)%09%(subject)','refs/heads','refs/remotes']);
  return {commits:gitLog(root,25),branches:rows.split('\n').filter(Boolean).map(row=>{
    const [hash,name,...rest]=row.split('\t');return {hash,name,subject:rest.join(' ')};
  })};
}

export function compareGit(root,requested,current=gitStatus(root,true)){
  const base=!requested||requested==='HEAD'?current.head:resolveCommit(root,requested);
  const subject=base?firstLine(root,['log','-1','--format=%s',base]):'No commits yet';
  if(base===current.head)return {...current,base,subject};
  const parts=runGit(root,['diff','--no-ext-diff','--no-textconv','--name-status','-z','--find-renames',base,'--']).split('\0');
  const live=new Map(current.entries.map(e=>[e.path,e]));
  const rows=[],seen=new Set();
  for(let i=0;parts[i];){
    const code=parts[i++][0],from=code==='R'?parts[i++]:undefined,file=parts[i++];
    seen.add(file);rows.push(code+'  '+file);if(from)rows.push(from);
  }
  // Apply the same path policy to historical names, including deletions absent from today's index.
  const history=gitStatus(root,true,rows.join('\0'),base);
  const entries=history.entries.map(e=>{
    const now=live.get(e.path);
    return {...e,code:e.code.trim(),staged:!!now?.staged,worktree:now?.worktree||' ',index:now?.index||' '};
  });
  for(const e of current.entries)if(e.untracked&&!seen.has(e.path))entries.push(e);
  const excluded=history.excluded+current.excluded;
  return {...current,base,subject,entries,excluded,total:entries.length+excluded,clean:!entries.length&&!excluded};
}

// Only read a path already admitted by this comparison. Never resolve a user-supplied revision expression.
export function reviewFile(root,file,status){
  const patch=gitDiff(root,file,status);
  const entry=status.entries.find(e=>e.path===file);
  const readBlob=(ref,name)=>{
    const spec=ref+':'+name;
    const size=firstLine(root,['cat-file','-s',spec]);
    if(!size)return '';
    if(Number(size)>2000000)throw Error('File exceeds the 2 MB editor limit.');
    return runGit(root,['cat-file','blob',spec]);
  };
  try{
    const base=status.base??status.head;
    const original=base?readBlob(base,entry.from||file):'';
    let modified='';
    if(!entry.deleted){
      const full=path.join(root,file),stat=fs.lstatSync(full);
      if(!stat.isFile()||stat.nlink!==1||stat.size>2000000||!fs.realpathSync.native(full).startsWith(fs.realpathSync.native(root)+path.sep))throw Error('File cannot be previewed.');
      modified=fs.readFileSync(full,'utf8').replace(/\r\n/g,'\n');
    }
    const indexOnly=entry.staged&&original===modified&&!entry.from;
    if(indexOnly)modified=readBlob('',file);
    if(original.includes('\0')||modified.includes('\0'))throw Error('Binary file.');
    return {...patch,original,modified,indexOnly};
  }catch(e){return {...patch,notice:e.message};}
}

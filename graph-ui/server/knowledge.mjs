// Entity: Entity Wiki
// Relationship: Matches each feature to a canonical Markdown heading and resolves repository-relative references.
// Entity: CodeGraph
// Relationship: Resolves feature membership, file responsibilities, direct test imports and documentation from the selected Git worktree and filters its live change paths.
import fs from 'node:fs';
import {inspectHeader} from './codegraph.mjs';
import path from 'node:path';
// Entity: Application Startup
// Relationship: Shares the indexed CBM file inventory across graph and structural requests without scanning folders.
import { activeRepository } from './active-repo.mjs';
import ignore from 'ignore';
import { indexedFiles } from './codegraph-session.mjs';

/** The repository the active Harness session is working in. */
export const DEFAULT_REPO = activeRepository().root;
const IGNORED = new Set(['.git', '.codeforest', '.codebase-memory', 'HermesLatest', 'EngraphisLatest', 'GraphitiLatest', '.hh', 'vendored', 'recovered', '.cache', '.codex', '.claude', '.dsh', '__pycache__', 'spillover', 'tool-output', 'transcripts', 'tmp', 'fixtures', 'node_modules', '.venv', 'venv', 'dist', 'build', 'outputs', 'recovery', 'coverage', '.next', 'db', 'data', 'vendor']);
const SOURCE_EXT = new Set(['.ts','.tsx','.mts','.cts','.js','.jsx','.mjs','.cjs','.py','.pyi','.rs','.php','.java','.kt','.swift','.go','.cpp','.c','.cs','.hpp','.h','.rb','.html','.css','.scss','.vue','.svelte','.sql','.sh','.ps1','.dart','.lua','.ex','.zig','.r','.scala','.pl','.clj']);
const CONFIG_EXT = new Set(['.json','.jsonc','.json5','.toml','.yaml','.yml','.xml','.ini','.conf','.properties','.cfg','.lock']);
const DOCUMENT_EXT = new Set(['.md','.mdx','.markdown','.rst','.adoc','.wiki']);
const PRIVATE = /(?:^|\/)(?:\.env[^/]*|env|[^/]+\.env\.[^/]+|\.?credentials?|secrets?|\.netrc|\.npmrc|\.pypirc|id_rsa|id_ed25519|auth\.json|\.?credentials?[._-][^/]+|\.?secrets?[._-][^/]+)(?:\/|$)|\.(?:env|pem|key|crt|kdbx|pfx|p12|jks|keystore)$/i;
export function privatePath(p){
  const file=p.replaceAll('\\','/');
  return PRIVATE.test(file)||
    /(?:^|\/)(?:conversations|sessions|runtime-cache|tool-outputs)(?:\/|$)|(?:^|\/)(?:conversation|transcript|tool[-_]output|spillover)(?:[-_.][^/]*)?\.(?:txt|jsonl?|md)$/i.test(file)||
    /\.(?:sqlite3?|db)(?:-wal|-shm|-journal)?$|\.dump$|(?:^|\/)db\/full_backup\.sql$|\.sqlite\.migration\.lock$/i.test(file);
}

/** Whether a filesystem event path can change the CodeForest inventory. */
export function isLiveRepositoryPath(file){
  const rel=String(file||'').replaceAll('\\','/').replace(/^\.\//,'');
  if(!rel||rel.startsWith('/')||/^[a-z]:\//i.test(rel)||rel.split('/').includes('..'))return false;
  const parts=rel.split('/'),name=parts.at(-1),ext=path.extname(name).toLowerCase();
  if(parts.some(part=>IGNORED.has(part))||privatePath(rel))return false;
  if(/(?:^|\/)(?:output|\.vitest|integrations\/dsh\/lib|__pycache__)\//.test(rel))return false;
  if(/\.(?:min\.js|bundle\.js|generated\.ts|tsbuildinfo|map)$/i.test(name))return false;
  const configName=/^(?:Dockerfile|Makefile|CMakeLists\.txt|\.gitignore|\.cbmignore|\.editorconfig|\.gitattributes)$/.test(name);
  return configName||SOURCE_EXT.has(ext)||CONFIG_EXT.has(ext)||DOCUMENT_EXT.has(ext);
}

const TEST_RE = /(?:^|[._-])(?:spec|test)\.[^.]+$|(?:^|\/)test_[^/]+\.py$|_test\.py$/;
const cache = new Map();

function walk(root, snapshot) {
  const found = { source: [], docs: [], tests: [], inventory: [], excluded: {} };
  const skip = reason => { found.excluded[reason]=(found.excluded[reason]||0)+1; };
  const ignored=new Set(snapshot?.ignored||[]);
  const listed=snapshot?.listed||[];
  const realRoot=fs.realpathSync.native(root);
  for (const rel of new Set(listed)) {
    if(!rel) continue;
    const parts=rel.split('/');
    const name=parts.at(-1);
    const ext=path.extname(rel).toLowerCase();
    if(ignored.has(rel)){skip('.cbmignore');continue;}
    if (privatePath(rel) || parts.includes('.codeforest') || name.startsWith('.codeforest-')) { skip('private'); continue; }
    if(parts.some(s=>IGNORED.has(s)) || /(?:^|\/)(?:output|\.vitest|integrations\/dsh\/lib|__pycache__)\//.test(rel)
      || /\.(?:min\.js|bundle\.js|generated\.ts|tsbuildinfo|map)$/.test(name)) { skip('generated, dependency or excluded tree');continue; }
    const isDoc=DOCUMENT_EXT.has(ext);
    const config=CONFIG_EXT.has(ext)||/^(?:Dockerfile|Makefile|CMakeLists.txt|\.gitignore|\.cbmignore|\.editorconfig|\.gitattributes)$/.test(name);
    if(!isDoc&&!config&&!SOURCE_EXT.has(ext)){skip('non-source');continue;}
    // Keep upstream library paths available without treating imported code as our annotations.
    const library=parts[0]==='agent-products' && parts[1]!=='nrgsim';
    const absolute=path.join(root,rel);
    try {
      const stat=fs.lstatSync(absolute);
      if(!stat.isFile()||!fs.realpathSync.native(absolute).startsWith(realRoot+path.sep)){skip('link or non-file');continue;}
      if(stat.size>2_000_000){skip('larger than 2 MB');continue;}
    } catch {skip('unavailable');continue;}
    const kind=isDoc ? isSkillDoc(rel)||name==='SKILL.md'?'skill':(parts.some(s=>s.toLowerCase()==='wiki') || rel.startsWith('docs/entities/'))||ext==='.wiki'?'wiki':'doc'
      :config?'config':TEST_RE.test(rel)?'test':'file';
    found.inventory.push({file:rel,kind});
    if(library&&!isDoc)continue;
    if(isDoc)found.docs.push(rel);
    else if(!config) (kind==='test'?found.tests:found.source).push(rel);
  }
  return found;
}

// A path must resolve to an actual file. Repeated explicit mentions retain all line references.
function documentLinks(file,text,known,byTitle) {
  const links=new Map();
  let fenced=false;
  const add=(raw,kind,line)=>{
    if(!raw||/^(?:[a-z]+:|#|\/\/)/i.test(raw))return;
    try {raw=decodeURIComponent(raw.split(/[?#|]/)[0]).replaceAll('\\','/').trim();}catch{return;}
    if(!raw)return;
    const relative=path.posix.normalize(path.posix.join(path.posix.dirname(file),raw));
    const direct=raw.replace(/^\.?\//,'');
    const targets=raw.startsWith('/')?[direct]:[relative,direct];
    if(kind==='wiki')targets.push(relative+'.md',direct+'.md',byTitle.get(raw));
    const target=targets.find(p=>p&&known.has(p));
    if(!target||target===file)return;
    const key=kind+'\0'+target;
    if(!links.has(key))links.set(key,{target,kind,lines:[]});
    links.get(key).lines.push(line);
  };
  text.split(/\r?\n/).forEach((line,i)=>{
    if(/^\s*(?:~~~|`{3})/.test(line)){fenced=!fenced;return;}
    if(fenced)return;
    for(const m of line.matchAll(/\[[^\]]*\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^)]*["'])?\s*\)/g))add(m[1],'markdown',i+1);
    for(const m of line.matchAll(/\[\[([^\]]+)\]\]/g))add(m[1],'wiki',i+1);
    for(const m of line.matchAll(/@\{([^}]+)\}/g))add(m[1],'authored',i+1);
    for(const m of line.matchAll(/\x60([^\x60\s]+\.[\w]{1,10})\x60/g))add(m[1],'path',i+1);
    for(const m of line.matchAll(/(?:^|\s)((?:\.{1,2}\/)?(?:[\w@.-]+\/)+[\w.-]+\.\w+)\b/g))add(m[1],'path',i+1);
  });
  return [...links.values()];
}

function stripFencedMarkdown(text) {
  const out = [];
  let fence = null;
  for (const line of text.split(/\r?\n/)) {
    const marker = line.match(/^\s*(```+|~~~+)/);
    if (marker) { fence = fence ? null : marker[1][0]; continue; }
    if (!fence) out.push(line.replace(/`[^`]*`/g, ''));
  }
  return out.join('\n');
}

function parseMentions(text) {
  const mentions = [];
  for (const m of stripFencedMarkdown(text).matchAll(/@\{([^{}\n]{1,200})\}/g)) mentions.push(m[1].trim());
  return mentions;
}

/** One exact Entity name occurrence, bounded so `Team` does not match `Teams`. */
function countLiteralName(text, name) {
  if (!name) return { count: 0, lines: [] };
  let count = 0;
  const lines = [];
  let pos = 0;
  while ((pos = text.indexOf(name, pos)) !== -1) {
    const before = pos === 0 ? '' : text[pos - 1];
    const after = text[pos + name.length] || '';
    if (!/[A-Za-z0-9_]/.test(before) && !/[A-Za-z0-9_]/.test(after)) {
      if (count === 0 || lines.length < 5) {
        let line = 1;
        for (let i = 0; i < pos; i += 1) if (text.charCodeAt(i) === 10) line += 1;
        lines.push(line);
      }
      count += 1;
    }
    pos += name.length;
  }
  return { count, lines };
}

function isSkillDoc(file) {
  return /(^|\/)(skills|\.agents\/skills)\//.test(file);
}

function build(root = activeRepository().root, snapshot) {
  const found = walk(root,snapshot);
  const sourceSet = new Set(found.source);
  const known = new Set(found.inventory.map(item=>item.file));
  const texts=new Map(snapshot?.texts||[]);
  for(const file of texts.keys())if(!known.has(file))texts.delete(file);
  let textBytes=[...texts.values()].reduce((sum,text)=>sum+Buffer.byteLength(text),0);
  const readFile=file=>{
    if(texts.has(file))return texts.get(file);
    const text=fs.readFileSync(path.join(root,file),'utf8'),bytes=Buffer.byteLength(text);
    if(textBytes+bytes<=64*1024*1024){texts.set(file,text);textBytes+=bytes;}
    return text;
  };
  const linesByPath = new Map();
  const byTitle=new Map();
  for(const file of found.docs){
    const title=path.basename(file,path.extname(file)); byTitle.set(title,byTitle.has(title)?null:file);
  }
  const files = new Map();
  const entities = new Map();
  const docs = new Map();
  const tests = new Map();
  const unresolved = [];
  const entityNames = () => [...entities.keys()];

  const entityOf = (name) => {
    if (!entities.has(name)) entities.set(name, { name, code: [], tests: [], docs: [] });
    return entities.get(name);
  };

  for (const file of found.source.concat(found.tests)) {
    let text = '';
    try { text = readFile(file); } catch { continue; }
    linesByPath.set(file,text.split('\n').length);
    const {pairs,issues,status} = inspectHeader(text, file);
    const isTest = found.tests.includes(file);
    const record = { file, issues, header:status, filePath: file, kind: isTest ? 'test' : 'source', entities: [...new Set(pairs.map(p => p.entity))],
      relationships: pairs.map(({ entity, relationship }) => ({ entity, relationship })) };
    files.set(file, record);
    for (const pair of pairs) {
      const e = entityOf(pair.entity);
      (isTest ? e.tests : e.code).push({ file, relationship: pair.relationship });
    }
  }
  for (const file of found.tests) {
    const record = files.get(file);
    if (record) tests.set(file, record);
  }

  for (const file of found.docs) {
    let text = '';
    try { text = readFile(file); } catch { continue; }
    linesByPath.set(file,text.split('\n').length);
    const title = /^#\s+([^\r\n]+)\s*$/m.exec(text)?.[1]?.trim();
    const page = /^docs\/entities\/[^/]+\.md$/i.test(file) && title ? entities.get(title) : undefined;
    if (page) {
      if (page.page) unresolved.push({kind:'duplicate-entity-page',file,value:title});
      else {
        page.page=file;
        page.description=text.slice(text.indexOf(title)+title.length).trim().split(/\r?\n\s*\r?\n/)[0]?.trim();
      }
    }
    const kind = isSkillDoc(file) ? 'skill' : 'doc';
    const mentions = [...new Set(parseMentions(text))];
    const resolvedEntities = [];
    const links = documentLinks(file,text,known,byTitle);
    const fileRefs = [...new Set(links.map(l=>l.target))];
    const missing = [];
    for (const mention of mentions) {
      if (entities.has(mention)) { resolvedEntities.push(mention); continue; }
      if (sourceSet.has(mention.replace(/^\.\//, '')) || found.docs.includes(mention)) {
        continue;
      }
      missing.push(mention);
    }
    const literalMentions = [];
    for (const name of entityNames()) {
      const hit = countLiteralName(text, name);
      if (hit.count) literalMentions.push({ entity: name, count: hit.count, lines: hit.lines });
    }
    if(page&&!resolvedEntities.includes(title))resolvedEntities.push(title);
    const authored = new Set(resolvedEntities);
    for (const hit of literalMentions) {
      if (!page && !file.startsWith('docs/entities/') && !resolvedEntities.includes(hit.entity)) resolvedEntities.push(hit.entity);
    }
    for (const name of resolvedEntities) {
      const evidence = literalMentions.find(item => item.entity === name);
      entityOf(name).docs.push({
        file, kind, source: page?.name===name?'entity-page':authored.has(name) ? 'authored-mention' : 'name-mention',
        ...(evidence ? { count: evidence.count, lines: evidence.lines } : {}),
      });
    }
    docs.set(file, { file, title, kind, links, mentions, entities: resolvedEntities, files: fileRefs, missing, literalMentions });
    for (const m of missing) unresolved.push({ kind: 'markdown-mention', file, value: m });
  }

  // Discover tests via actual import/require paths and annotation entities.
  for (const [file, record] of [...tests].map(([k]) => [k, files.get(k)])) {
    if (!record) continue;
    let text = '';
    try { text = readFile(file); } catch { continue; }
    const linkedFiles = new Set();
    for (const m of text.matchAll(/(?:from\s+|import\s*\(|require\s*\()\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      if (!spec.startsWith('.')) continue;
      let resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
      // TypeScript ESM commonly imports the emitted extension, even when only source exists.
      const sourceExt = /\.[cm]?tsx?$/.test(file) ? ({'.js':['.ts','.tsx'],'.jsx':['.tsx'],'.mjs':['.mts'],'.cjs':['.cts']})[path.posix.extname(resolved)] : undefined;
      const emitted = (sourceExt||[]).map(ext=>resolved.slice(0,-path.posix.extname(resolved).length)+ext);
      for (const candidate of [resolved, ...emitted, `${resolved}.ts`, `${resolved}.tsx`, `${resolved}.js`, `${resolved}.jsx`, `${resolved}/index.ts`, `${resolved}/index.tsx`]) {
        if (files.has(candidate)) { linkedFiles.add(candidate); break; }
      }
    }
    if (file.endsWith('.py')) {
      for (const match of text.matchAll(/^\s*(?:from\s+([.\w]+)\s+import\s+(\w+)|import\s+([.\w]+))/gm)) {
        const module = match[1] || match[3];
        const dots = module.match(/^\.+/)?.[0].length || 0;
        const parts = module.slice(dots).replaceAll('.', '/');
        const target = dots ? path.posix.join(path.posix.dirname(file), '../'.repeat(dots-1),parts) : parts;
        const candidates = [target, ...(match[2] ? [path.posix.join(target,match[2])] : [])];
        for (const mod of candidates) {
          const local = path.posix.join(path.posix.dirname(file),mod+'.py');
          const suffix = mod+'.py';
          const matches = [...sourceSet].filter(p=>p===suffix || (!dots&&p.endsWith('/'+suffix)));
          if (!dots && sourceSet.has(local)) linkedFiles.add(local);
          else if(matches.length===1) linkedFiles.add(matches[0]);
        }
      }
    }
    const inferredEntities = new Set();
    for (const dep of linkedFiles) for (const ent of files.get(dep)?.entities || []) {
      if (!record.entities.includes(ent)) inferredEntities.add(ent);
    }
    record.inferredEntities = [...inferredEntities];
    const linkedEntities = new Set([...record.entities, ...inferredEntities]);
    record.linkedFiles = [...linkedFiles];
    for (const ent of linkedEntities) {
      const e = entityOf(ent);
      const existing = e.tests.find(t => t.file === file);
      if (existing) existing.linkedFiles = [...linkedFiles];
      else e.tests.push({ file, linkedFiles: [...linkedFiles] });
    }
    if (!linkedEntities.size) unresolved.push({ kind: 'unassociated-test', file, value: null });
  }

  // Files without authored annotations are surfaced, never guessed from names.
  for (const file of found.source) {
    const record = files.get(file);
    if (record && record.entities.length === 0) unresolved.push({ kind: 'missing-annotation', file, value: null });
  }

  const sortedEntities = [...entities.values()].sort((a, b) => a.name.localeCompare(b.name));
  const result={
    repo: root, generatedAt: new Date().toISOString(), sourceCount: found.source.length, testFileCount: found.tests.length,
    docCount: found.docs.length, entities: sortedEntities, files, docs, tests,
    inventory:found.inventory.map(f=>({...f, lines:linesByPath.get(f.file),header:/\.(?:[cm]?[jt]sx?|py|pyi|go|java|rs|cpp|c|h|cs|kt|rb|php|swift|sh|ps1)$/i.test(f.file)?files.get(f.file)?.header:undefined})), excluded:found.excluded, unresolved, counts: { entities: sortedEntities.length,
      annotatedSourceFiles: [...files.values()].filter(f => f.kind === 'source' && f.entities.length).length,
      testFiles: found.tests.length, associatedTestFiles: [...tests.values()].filter(t=>t.entities.length).length, markdownFiles: found.docs.length } };
  Object.defineProperty(result,'_texts',{value:texts,enumerable:false});
  return result;
}

const listing=new Map();
const policyVersion=root=>fs.lstatSync(path.join(root,'.cbmignore'),{throwIfNoEntry:false})?.mtimeMs;

// Evaluate current ignore files on the indexed paths only. No directory traversal.
export function allowedIndexedPaths(root,paths,{sourceOnly=true}={}){
  const policies=new Map();
  const readPolicy=file=>{
    if(policies.has(file))return policies.get(file);
    const stat=fs.lstatSync(file,{throwIfNoEntry:false});
    if(stat?.isSymbolicLink()||(stat&&!stat.isFile()))throw Error('Invalid ignore policy.');
    const value=stat?ignore().add(fs.readFileSync(file,'utf8')):null;
    policies.set(file,value);return value;
  };
  const cbm=readPolicy(path.join(root,'.cbmignore'));
  return paths.filter(raw=>{
    if(typeof raw!=='string')return false;
    const file=raw.replaceAll('\\','/');
    const parts=file.split('/');
    if(!file||file.startsWith('/')||/^[a-z]:/i.test(file)||parts.some(part=>!part||part==='.'||part==='..'||IGNORED.has(part))||privatePath(file))return false;
    if(sourceOnly&&!isLiveRepositoryPath(file))return false;
    let candidate=root;
    for(const part of parts){candidate=path.join(candidate,part);if(fs.lstatSync(candidate,{throwIfNoEntry:false})?.isSymbolicLink())return false;}
    if(cbm?.ignores(file))return false;
    for(let i=0;i<parts.length;i++){
      const prefix=parts.slice(0,i),matcher=readPolicy(path.join(root,...prefix,'.gitignore'));
      if(matcher?.ignores(parts.slice(i).join('/')))return false;
    }
    return true;
  });
}

// Return already indexed, visible files for this save batch.
export async function changedInventory(root,paths){
  const requested=new Set(paths);
  const snapshot=await prepareInventory(root);
  return snapshot.inventory.filter(item=>requested.has(item.file));
}

// Do not block the shared HTTP event loop on a cold worktree or duplicate React loads.
export async function prepareInventory(root,refresh=false){
  const key=path.resolve(root),previous=cache.get(key),policy=policyVersion(key);
  if(!refresh&&previous&&previous.policy===policy&&Date.now()-previous.at<120000){
    // The persisted graph already proves these paths were admitted. Keep the
    // warm read to an in-memory lookup; an explicit refresh re-applies ignores.
    return previous.value;
  }
  if(listing.has(key)){if(!refresh)return listing.get(key);await listing.get(key);}
  const task=(async()=>{
    let listed,indexAvailable=true;
    if(refresh){
      try{listed=await indexedFiles(root);}catch(error){
        if(!String(error?.message||error).includes('No Code Based Memory index exists'))throw error;
        listed=[];indexAvailable=false;
      }
    }else{
      // CodeForest owns this inventory. CBM is optional enrichment, not the source
      // of truth for opening, selecting or navigating an existing graph.
      const {graphStoreKnowledge}=await import('./graph-store.mjs');
      const stored=graphStoreKnowledge(root);
      if(stored){
        cache.set(key,{at:Date.now(),policy,value:stored,listed:stored.inventory.map(item=>item.file),saved:previous?.saved||[]});
        return stored;
      }
      listed=[];indexAvailable=false;
    }
    if(policy!==policyVersion(key))throw Error('Ignore policy changed while reading repository. Reload to apply it.');
    const current=cache.get(key);
    if(!refresh&&current&&current!==previous&&current.policy===policy)return current.value;
    listed=[...new Set([...listed,...(previous?.saved||[])])];
    const value=build(root,{listed:refresh?allowedIndexedPaths(root,listed):listed});
    value.indexAvailable=indexAvailable;
    cache.set(key,{at:Date.now(),policy,value,listed,saved:previous?.saved||[]});
    return value;
  })();
  listing.set(key,task);
  try{return await task;}finally{listing.delete(key);}
}

export function knowledge(root = DEFAULT_REPO, refresh = false) {
  const key = path.resolve(root || activeRepository().root);
  const hit = cache.get(key);
  const policy = fs.lstatSync(path.join(key,'.cbmignore'),{throwIfNoEntry:false})?.mtimeMs;
  if (!refresh && hit && hit.policy===policy && Date.now() - hit.at < 120000) return hit.value;
  const listed=hit?.listed||hit?.value.inventory.map(item=>item.file)||[];
  const value = build(root,{listed:allowedIndexedPaths(root,listed)});
  value.indexAvailable=hit?.value.indexAvailable??false;
  cache.set(key, { at: Date.now(), policy, value, listed,saved:hit?.saved||[] });
  return value;
}

/** Incorporate one explicitly saved path without discovering or indexing other files. */
export function recordSavedPath(root,file){
  const key=path.resolve(root),hit=cache.get(key);
  if(!allowedIndexedPaths(root,[file]).length)throw Error('Saved path is excluded.');
  const listed=[...new Set([...(hit?.listed||[]),file])];
  const texts=new Map(hit?.value._texts||[]);texts.delete(file);
  const value=build(root,{listed:allowedIndexedPaths(root,listed),texts});
  value.indexAvailable=hit?.value.indexAvailable??false;
  cache.set(key,{at:Date.now(),policy:policyVersion(key),value,listed,saved:[...new Set([...(hit?.saved||[]),file])]});
  return value;
}

export function listEntities(root) {
  const k = knowledge(root || activeRepository().root);
  return { repo: k.repo, counts: k.counts, entities: k.entities.map(e => ({ name:e.name,description:e.description,page:e.page,codeCount: e.code.length,
    testCount: e.tests.length, docCount: e.docs.length,
    skillCount: e.docs.filter(doc => doc.kind === 'skill').length })), unresolved: k.unresolved.length };
}

export function getEntity(root, names) {
  const k = knowledge(root || activeRepository().root);
  const wanted = [...new Set(names.filter(Boolean))];
  const found = wanted.map(n => k.entities.find(e => e.name === n)).filter(Boolean);
  const missing = wanted.filter(n => !found.some(e => e.name === n));
  const code = new Map(); const tests = new Map(); const docs = new Map();
  for (const e of found) {
    for (const c of e.code) {
      if (!code.has(c.file)) code.set(c.file, { ...c, entities: [e.name], relationships: [{ entity: e.name, relationship: c.relationship }] });
      else {
        const record = code.get(c.file);
        if (!record.entities.includes(e.name)) record.entities.push(e.name);
        record.relationships.push({ entity: e.name, relationship: c.relationship });
      }
    }
    for (const t of e.tests) {
      if (!tests.has(t.file)) tests.set(t.file, { ...t, entities: [] });
      const record = tests.get(t.file);
      if (!record.entities.includes(e.name)) record.entities.push(e.name);
    }
    for (const d of e.docs) {
      if (!docs.has(d.file)) docs.set(d.file, { file: d.file, kind: d.kind || 'doc', entities: [], lines: d.lines, source: d.source });
      const record = docs.get(d.file);
      if (!record.entities.includes(e.name)) record.entities.push(e.name);
    }
  }
  return { requested: wanted, missing, entities: found, code: [...code.values()], tests: [...tests.values()], docs: [...docs.values()] };
}

export function getFileContext(root, filePath) {
  const k = knowledge(root || activeRepository().root);
  const file = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  const record = k.files.get(file);
  if (!record) return { file, found: false, unresolved: [{ kind: 'file-not-found', file }] };
  const docs = [...k.docs.values()].filter(d => d.entities.some(e => record.entities.includes(e)));
  const skills = [...k.docs.keys()].filter(p => /(^|\/)(skills|\.agents\/skills)\//.test(p) && docs.some(d => d.file === p));
  return { file, found: true, kind: record.kind, entities: record.entities, relationships: record.relationships,
    inferredEntities: record.inferredEntities || [], linkedFiles: record.linkedFiles || [], docs: docs.map(d => d.file), skills, tests: record.kind === 'test' ? [file] :
      [...k.tests.values()].filter(t => (t.linkedFiles || []).includes(file)).map(t => t.file) };
}

export function getDocumentContext(root, docPath) {
  const k = knowledge(root || activeRepository().root);
  const file = docPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const doc = k.docs.get(file);
  if (!doc) return { file, found: false, unresolved: [{ kind: 'document-not-found', file }] };
  const code = new Set(); for (const name of doc.entities) for (const c of (k.entities.find(e => e.name === name)?.code || [])) code.add(c.file);
  return { file, found: true, mentions: doc.mentions, entities: doc.entities, files: doc.files, code: [...code], unresolved: doc.missing.map(value => ({ kind: 'unresolved-mention', file, value })) };
}

export function searchKnowledge(root, query, limit = 12) {
  const k = knowledge(root || activeRepository().root); const q = String(query || '').toLowerCase().trim();
  if (!q) return { query, results: [] };
  const results = [];
  for (const e of k.entities) if (e.name.toLowerCase().includes(q)) results.push({ type: 'entity', name: e.name, codeCount: e.code.length, docCount: e.docs.length, testCount: e.tests.length });
  for (const f of k.files.values()) for (const r of f.relationships) if (r.relationship.toLowerCase().includes(q)) results.push({ type: 'relationship', entity: r.entity, file: f.file, text: r.relationship });
  for (const d of k.docs.values()) if (d.file.toLowerCase().includes(q)) results.push({ type: 'document', file: d.file, entities: d.entities });
  return { query, results: results.slice(0, Math.max(1, Math.min(50, limit))) };
}

export function validateKnowledge(root) {
  const k = knowledge(root || activeRepository().root, true);
  return { repo: k.repo, counts: k.counts, unresolved: k.unresolved.slice(0, 300), unresolvedCount: k.unresolved.length,
    entitiesWithoutDocs: k.entities.filter(e => !e.docs.length).map(e => e.name),
    entitiesWithoutTests: k.entities.filter(e => !e.tests.length).map(e => e.name) };
}

/** Markdown and skills list with their resolved Entity associations. */
export function listDocuments(root) {
  const k = knowledge(root || activeRepository().root);
  const docs = [...k.docs.values()].sort((a, b) => a.file.localeCompare(b.file)).map(doc => ({
    file: doc.file, kind: doc.kind, entities: doc.entities, files: doc.files,
    literalMentions: doc.literalMentions.map(m => m.entity),
    missing: doc.missing,
  }));
  return {
    repo: k.repo,
    counts: { docs: docs.filter(d => d.kind === 'doc').length, skills: docs.filter(d => d.kind === 'skill').length },
    docs,
  };
}

export function repositoryGraph(root, refresh=false) {
  const k=knowledge(root,refresh);
  const bundle=getEntity(root,k.entities.map(e=>e.name));
  return {repo:root, inventory:k.inventory, excluded:k.excluded, counts:k.counts,indexAvailable:k.indexAvailable,
    unresolved:k.unresolved.length, bundle, tests:[...k.tests.values()].map(({file,linkedFiles,entities})=>({file,linkedFiles,entities})),
    documents:[...k.docs.values()].map(({file,title,entities,links,kind})=>({file,title,entities,links,kind})),
    summaries:listEntities(root).entities };
}

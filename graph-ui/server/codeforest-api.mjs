// Entity: Source Editing
// Relationship: Routes editor reads, worktree-bound saves, language requests and safe Markdown image loads.
// Entity: CodeGraph
// Relationship: Serves repository files, feature descriptions, header scans and structural evidence to the graph.
// Entity: Agent Integration
// Relationship: Routes worktree-scoped MCP reads, runner requests and visual operations through the shared local service.
// Entity: Change Review
// Relationship: Serves Git baselines, validated comparison rows and read-only before and after text.
import {localConnection,connectionFor,home as connectionHome} from './provider.mjs';
import { scanCodeGraph } from './codegraph.mjs';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {editorAsset} from './editor-assets.mjs';
import {workbenchAsset} from './workbench-assets.mjs';
import {readEditor,saveEditor,createPage,analyzePython,readImage} from './editor.mjs';
import {graphStoreSummary,reconcileGraphStore,syncGraphPaths,persistGraphEffects,readGraphEffects} from './graph-store.mjs';
import {runGraphRail} from './graph-rail.mjs';
import {connectedView, openView, closeViews, openWorkspaceFor, reportSelection, visualTools, visualTool, emit } from './visual.mjs';
import { buildInfo } from './build-info.mjs';
import { openIndex, releaseIndexes, searchIndex } from './codegraph-session.mjs';
import { activeRepository, repositoryFor } from './active-repo.mjs';
import { prepareInventory, privatePath, allowedIndexedPaths, repositoryGraph, listEntities, getEntity, getFileContext, getDocumentContext, searchKnowledge, validateKnowledge, listDocuments, knowledge } from './knowledge.mjs';
import { compareGit, gitRefs, reviewFile, pollStatus, gitStatus, gitDiff, gitLog, reviewChange, runGit } from './git-tools.mjs';
import { runTests, testRunnerInfo } from './test-runner.mjs';
import { featureMiniSpec, listSourceFiles } from './features.mjs';
import { startAssessment, getAssessment, cancelAssessment } from './assessment.mjs';
import { structuralDependencies } from './structural.mjs';
import { loadOrBuildIndex, semanticIndexStatus, selectEntities, getFileStructuralConnections, getFileGitStatus, getAssociatedTests, getEntityAtFile } from './semantic-index.mjs';
import { recordHookActivity } from './codex-activity.mjs';
import { getWorkspaceActivity, publishWorkspaceActivity } from './workspace-activity.mjs';
import { rememberOpenDshSurface } from './deepseek-coder.mjs';
import { ReviewHandoffs } from './review-handoffs.mjs';
import { recordTestEvidence, listTestEvidence } from './test-evidence.mjs';

const JSON_TYPE = 'application/json; charset=utf-8';
const CODEGRAPH_UI_ORIGIN = process.env.CODEGRAPH_UI_ORIGIN || 'http://127.0.0.1:9749';
// Keep the native response through development reloads. Index revision and worktree are part of every key.
const layoutCache = globalThis[Symbol.for('cf.layout.cache')] ??= new Map();
const layoutPending = globalThis[Symbol.for('cf.layout.pending')] ??= new Map();

const repoProperty = { type: 'string', description: 'Absolute path of the selected local folder. Pass it on each call.' };

const tools = [
  ...visualTools,
  ['index_repository', 'Explicitly index this folder using the existing Code Based Memory daemon.', { repo: repoProperty, full: { type: 'boolean' } }],
  ['list_entities', 'List existing Entity/category names with code, documentation and test counts.', { repo: repoProperty }],
  ['list_categories', 'Alias for list_entities: categories are Entities.', { repo: repoProperty }],
  ['get_entity', 'Return associated production Code, narrative Relationships, docs and tests for one or more Entities.', { entities: { type: 'array', items: { type: 'string' } }, repo: repoProperty }],
  ['get_category_working_set', 'Alias for get_entity.', { entities: { type: 'array', items: { type: 'string' } }, repo: repoProperty }],
  ['get_file_context', 'Return a file’s Entity assignments, relationships, related docs and tests.', { file: { type: 'string' }, repo: repoProperty }],
  ['get_document_context', 'Resolve a Markdown document mention to Entities and Code.', { file: { type: 'string' }, repo: repoProperty }],
  ['list_documents', 'List Markdown documents and skills with resolved Entity mentions.', { repo: repoProperty }],
  ['get_document', 'Read one Markdown document with its resolved Entities and source references.', { file: { type: 'string' }, repo: repoProperty }],
  ['read_source', 'Read a bounded range of repository source lines.', { file: { type: 'string' }, startLine: { type: 'number' }, endLine: { type: 'number' }, repo: repoProperty }],
  ['search_knowledge', 'Search Entity names, narrative Relationships and Markdown.', { query: { type: 'string' }, limit: { type: 'number' }, repo: repoProperty }],
  ['validate_knowledge', 'Scan changed source headers, one file, uncategorized files or all source. Return CodeGraph pairs and verified neighboring evidence for review.', { repo: repoProperty,
    scope:{type:'string',enum:['changed','selected','all','uncategorized']},view:{type:'string'},files:{type:'array',items:{type:'string'}},file:{type:'string'},prefix:{type:'string'},offset:{type:'integer'},limit:{type:'integer'} }],
  ['search_cbm', 'Search native CodeGraph symbols or trace a qualified name with direction. Use offset for subsequent pages.', { direction:{type:'string',enum:['inbound','outbound','both']}, offset:{type:'integer'}, query: { type: 'string' }, mode: { type: 'string', enum: ['code', 'symbols'] }, limit: { type: 'number' }, repo: repoProperty }],
  ['audit_repository', 'Audit branches, working tree, Entity counts, documents, tests and the existing test runner.', { repo: repoProperty }],
  ['git_status', 'Read branch, HEAD, remote and working-tree status.', { repo: repoProperty }],
  ['git_diff', 'Read the actual Git diff for one eligible changed repository path.', { path: { type: 'string' }, base:{type:'string'},repo: repoProperty }],
  ['git_log', 'Read recent Git history.', { limit: { type: 'number' }, repo: repoProperty }],
  ['review_change', 'Review recorded scope, reported coding activity and test evidence. Set git=true only to request an optional Git comparison.', { allowedPaths: { type: 'array', items: { type: 'string' } }, view:{type:'string'},git:{type:'boolean'},repo: repoProperty }],
  ['run_tests', 'Run the repository’s existing test runner on optional focused paths.', { paths: { type: 'array', items: { type: 'string' } }, timeoutMs: { type: 'number' }, script: { type: 'string' }, repo: repoProperty }],
  ['list_source_files', 'List annotated source/test files, their Entity memberships, and Markdown documents.', { repo: repoProperty }],
  ['get_feature_mini_spec', 'Project a feature Mini Spec from existing Markdown, narrative Relationships, architectural constraints, tests and co-occurring Entities.', { entity: { type: 'string' }, repo: repoProperty }],
  ['review_assignment', 'Read the latest frozen handoff from a completed DeepSeek task: original Goal PromptSpec, starting and final Git revisions, selected scope, and recorded test evidence. Omit assignmentId for the newest handoff.', { repo: repoProperty, assignmentId: { type: 'string', description: 'Optional review handoff/request UUID.' } }],
  ['publish_review_findings', 'Publish harness-independent review findings against an existing review assignment. Findings are stored beside that frozen handoff and exposed in the authenticated connector reviewAssignment. Any MCP client may call this after reviewing; this does not modify files, Git, or the Goal.', {
    repo: repoProperty,
    assignmentId: { type: 'string', description: 'Review assignment UUID from review_assignment.' },
    findings: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', required: ['title'], properties: {
      severity: { type: 'string', description: 'Finding severity such as P0, P1, P2, P3 or info.' },
      title: { type: 'string', description: 'Short actionable finding title.' },
      summary: { type: 'string', description: 'Finding details, impact and acceptance condition.' },
      file: { type: 'string' }, line: { type: 'integer' },
      recommendation: { type: 'string' }, evidence: { type: 'string' },
    }, additionalProperties: true } },
    summary: { type: 'string', description: 'Optional reviewer summary.' },
    reviewer: { type: 'string', description: 'Optional reviewer name or harness label.' },
  }],
];

const readOnlyTools = new Set([
  'get_selection', 'list_entities', 'list_categories', 'get_entity',
  'get_category_working_set', 'get_file_context', 'get_document_context',
  'list_documents', 'get_document', 'search_knowledge', 'validate_knowledge',
  'audit_repository', 'git_status', 'git_diff', 'git_log', 'review_change',
  'list_source_files', 'get_feature_mini_spec', 'review_assignment',
]);

function toolAnnotations(name) {
  if (readOnlyTools.has(name)) return { readOnlyHint: true, destructiveHint: false };
  // These reads also publish an investigation event to the open graph.
  if (name === 'read_source' || name === 'search_cbm' || name === 'publish_review_findings') {
    return { readOnlyHint: false, destructiveHint: false };
  }
  // Focus can replace a proposal or finish an armed test run. Repository tests execute local code.
  return { readOnlyHint: false, destructiveHint: true };
}

function send(res, status, value, type = JSON_TYPE) {
  res.statusCode = status; res.setHeader('content-type', type); res.setHeader('cache-control', 'no-store');
  res.end(typeof value === 'string' ? value : JSON.stringify(value));
}

function body(req,limit=2_000_000) {
  return new Promise((resolve, reject) => {
    req.setEncoding('utf8');
    let raw = '';
    req.on('data', chunk => { raw += chunk; if (raw.length > limit) reject(new Error('body_too_large')); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('invalid_json')); } });
    req.on('error', reject);
  });
}

function rootOf(args = {}, url = null) {
  const explicit = args.repo || (url && url.searchParams.get('repo'));
  if (explicit) {
    const resolved = repositoryFor(explicit);
    if (!resolved) throw new Error('repository_not_found');
    return resolved;
  }
  const active = activeRepository().root;
  if (!active) throw new Error('no_active_repository');
  return active;
}

function safePath(root, file) {
  const clean = String(file || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if(privatePath(clean)||!allowedIndexedPaths(root,[clean]).length||!knowledge(root).inventory.some(f=>f.file===clean))throw new Error('File is excluded or unavailable.');
  if (!clean || clean.startsWith('/') || /^[A-Za-z]:/.test(clean) || clean.split('/').includes('..')) throw new Error('invalid_file');
  const top = clean.split('/');
  if (['.git', 'node_modules', '.venv', 'venv', 'dist', 'build'].some(part => top.includes(part))) throw new Error('invalid_file');
  return clean;
}



function readSource(root, file, startLine = 1, endLine = 0) {
  const clean = safePath(root, file);
  const target = path.resolve(root, clean);
  const rootResolved = path.resolve(root);
  if (!target.startsWith(rootResolved + path.sep)) throw new Error('invalid_file');
  if (!fs.realpathSync(target).startsWith(fs.realpathSync(root) + path.sep)) throw new Error('invalid_file');
  const stat = fs.statSync(target);
  if (!stat.isFile()) throw new Error('invalid_file');
  if (stat.size > 2_000_000) throw new Error('file_too_large');
  const all = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const from = Math.max(1, Number(startLine) || 1);
  const to = Number(endLine) > 0 ? Math.min(all.length, Number(endLine)) : Math.min(all.length, from + 399);
  return {
    file: clean, startLine: from, endLine: to, totalLines: all.length,
    content: all.slice(from - 1, to).join('\n'), truncated: to < all.length || from > 1,
  };
}

function codegraphProjectName(root) {
  return root.replace(/\\/g, '/').replace(/^([A-Za-z]):\//, '$1-').replace(/\/+/g, '-').replace(/-+$/g, '');
}

/** Use the shared CodeGraph layout. A new index generation invalidates the previous layout. */
async function codegraphLayout(root, maxNodes, refresh = false) {
  const { project, indexed_at, status, nodes } = await openIndex(root);
  if (status !== 'ready') throw new Error('Code Based Memory index is ' + status + '. Retry when indexing finishes.');
  // Keep the initial structural context small and quick. A model can ask for
  // more symbols when it is actually auditing; files and Entity membership do not wait on this.
  const budget = Math.max(100, Number(maxNodes) || Math.min(Number(nodes) || 2000, 2000));
  const key = [root, project, indexed_at, budget].join("|");
  const hit = layoutCache.get(key);
  if (!refresh && hit && Date.now() - hit.at < hit.ttl) return hit.value;
  const pending = layoutPending.get(key);
  if (pending) return pending;
  const request = (async () => {
    const target = `${CODEGRAPH_UI_ORIGIN}/api/layout?${new URLSearchParams({ project, max_nodes: String(budget) })}`;
    let value;
    const deadline=AbortSignal.timeout(45000);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await fetch(target, {
          headers: { accept: 'application/json', 'accept-encoding':'identity', origin: CODEGRAPH_UI_ORIGIN, connection: 'close' },
          signal: deadline,
        });
        if (!response.ok) throw new Error('CodeGraph layout HTTP ' + response.status + ' ' + (await response.text()).slice(0, 140));
        value = await response.json();
        break;
      } catch (error) {
        if(deadline.aborted)throw new Error('Code Based Memory structure timed out. The file graph is still available.');
        if(error.cause?.code==='ECONNREFUSED')throw new Error('The Code Based Memory graph service is offline. Check its local UI connection.');
        if (attempt || !error.cause) throw new Error(error.cause?.code==='UND_ERR_RES_CONTENT_LENGTH_MISMATCH'
          ?'Code Based Memory stopped partway through the graph. Retry to load the complete structure.':'Code Based Memory layout ' + (error.cause?.code || error.message));
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
    if (!value || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) throw new Error('CodeGraph layout returned no graph');
    value.project = project;
    for(const id of layoutCache.keys())if(id.startsWith(root+'|'))layoutCache.delete(id);
    if(layoutCache.size>=4)layoutCache.delete(layoutCache.keys().next().value);
    layoutCache.set(key, { at: Date.now(), value, ttl: 1_800_000 });
    return value;
  })();
  layoutPending.set(key, request);
  try { return await request; }
  finally { if (layoutPending.get(key) === request) layoutPending.delete(key); }
}

function auditRepository(root) {
  const status = gitStatus(root);
  const entities = listEntities(root);
  const documents = listDocuments(root);
  const runner = testRunnerInfo(root);
  let diffStat = '';
  try { diffStat = runGit(root, ['diff', '--stat', 'HEAD'], { allowFailure: true }).trim(); } catch { diffStat = ''; }
  return {
    repo: root, branch: status.branch, head: status.head, headSubject: status.headSubject,
    remote: status.remote, upstream: status.upstream, ahead: status.ahead, behind: status.behind,
    workingTree: { clean: status.clean, entries: status.entries.slice(0, 100), total: status.entries.length, diffStat: diffStat.slice(0, 4000) },
    categories: entities.counts, unresolved: entities.unresolved,
    documents: documents.counts,
    testRunner: { runner: runner.runner, runners: runner.runners, script: runner.script, command: runner.command, available: runner.available },
    recentCommits: gitLog(root, 5),
  };
}

async function callTool(name, args = {}) {
  let root = rootOf(args);
  if(name==='focus_files'&&args.action==='finish'&&args.fromHook===true){
    root=openWorkspaceFor(root)||root;
    args={...args,repo:root};
  }
  if(name==='index_repository') {const result=await openIndex(root,true,args.full===true);await prepareInventory(root,true);return result;}
  if(name==='focus_files'&&args.action==='finish'){
    const turn=visualTool(root,name,args);
    if(!turn)return {ran:false};
    let summary;
    try{
      if(turn.tests.length){
        const result=await callTool('run_tests',{repo:root,paths:turn.tests,timeoutMs:180000});
        summary=result.summary;
      }
    }finally{
      if(connectedView(root,turn.view))visualTool(root,name,{repo:root,view:turn.view,action:'review'});
    }
    return {ran:!!turn.tests.length,summary,view:turn.view};
  }
  if (visualTools.some(([tool]) => tool === name)) {
    if(name==='focus_files'&&!['arm','finish','review'].includes(args.action))await prepareInventory(root);
    return visualTool(root,name,args);
  }
  if(!['git_status','git_diff','git_log','review_change','review_assignment','publish_review_findings'].includes(name))await prepareInventory(root);
  if (name === 'list_entities' || name === 'list_categories') return listEntities(root);
  if (name === 'get_entity' || name === 'get_category_working_set') {
    const bundle = getEntity(root, Array.isArray(args.entities) ? args.entities : [args.entity].filter(Boolean));
    return { ...bundle, structural: await structuralDependencies(root, bundle.code.map(entry => entry.file)) };
  }
  if (name === 'get_file_context') return getFileContext(root, String(args.file || ''));
  if (name === 'get_document_context') return getDocumentContext(root, String(args.file || ''));
  if (name === 'list_documents') return listDocuments(root);
  if (name === 'get_document') {
    const file = safePath(root, args.file);
    const context = getDocumentContext(root, file);
    const read = readSource(root, file, 1, 2000);
    return { ...context, content: read.content, truncated: read.truncated || read.totalLines > 2000, totalLines: read.totalLines };
  }
  if (name === 'read_source') {
    const read=readSource(root,String(args.file||''),Number(args.startLine)||1,Number(args.endLine)||0);
    if(args.repo)emit(root,{kind:'inspected',files:[read.file],line:read.startLine},args.view);
    return read;
  }
  if (name === 'search_knowledge') return searchKnowledge(root, String(args.query || ''), Number(args.limit) || 12);
  if (name === 'validate_knowledge'){
    if(args.scope==='selected'&&!Array.isArray(args.files)){
      const views=visualTool(root,'get_selection',{repo:root,view:args.view}).views;
      if(views.length!==1)throw Error('Select one open view.');
      args={...args,files:[...(views[0].files||[]),...(views[0].tests||[])]};
    }
    const validation=validateKnowledge(root);
    const layout=[...layoutCache.entries()].find(([key])=>key.startsWith(root+'|'))?.[1].value;
    const activity=getWorkspaceActivity(root);
    const edits=[...new Set((activity?.commands||[]).filter(e=>e.fileEffect==='edit'&&e.state==='complete').flatMap(e=>e.files||[]))];
    const codeGraph=scanCodeGraph(knowledge(root),{entries:edits.map(path=>({path,code:'reported'})),total:edits.length,excluded:0},args,layout);
    if(args.file||args.scope||args.prefix)return {repo:root,codeGraph};
    return {...validation,codeGraph};
  }
  if (name === 'search_cbm') {
    const [result,inventory]=await Promise.all([searchIndex(root,args),prepareInventory(root)]);
    const allowed=new Set(inventory.inventory.map(f=>f.file));
    result.matches=result.matches.filter(m=>allowed.has(m.file));
    result.output=JSON.stringify(result.matches);
    if(args.repo)emit(root,{kind:'inspected',files:[...new Set(result.matches.map(hit=>hit.file).filter(Boolean))]},args.view);
    return result;
  }
  if (name === 'audit_repository') return auditRepository(root);
  if (name === 'git_status') return gitStatus(root,true);
  if (name === 'git_diff') return gitDiff(root,args.path,compareGit(root,args.base));
  if (name === 'git_log') return gitLog(root, Number(args.limit) || 10);
  if (name === 'review_change') {
    if(args.git===true)return reviewChange(root,Array.isArray(args.allowedPaths)?args.allowedPaths:[]);
    const work=getWorkspaceActivity(root);
    let views=[];
    try{views=visualTool(root,'get_selection',{repo:root,view:args.view}).views;}catch{/* No open view means no recorded scope. */}
    let recordedTests=[];
    try{const binding=connectionFor(root);if(binding)recordedTests=listTestEvidence(root,binding.repositoryId).slice(0,10);}catch{/* Report no durable evidence when unavailable. */}
    const files=effect=>[...new Set((work?.commands||[]).filter(item=>item.fileEffect===effect&&item.state==='complete').flatMap(item=>item.files||[]))];
    return {repo:root,request:(work?.messages||[]).find(item=>item.kind==='user')?.text||null,
      scopes:views.map(item=>({view:item.view,plan:item.plan||null,verification:item.verification||null})),
      reportedReads:files('read'),reportedEdits:files('edit'),recordedTests,
      note:'Reported activity may be incomplete. Before and after content is unavailable unless captured separately.'};
  }
  if (name === 'run_tests') {
    if (!args.repo || !Array.isArray(args.paths) || !args.paths.length) throw new Error('Provide the worktree and explicit test paths.');
    const files = new Set(knowledge(root).inventory.filter(item=>item.kind==='test').map(item=>item.file));
    if(args.paths.some(p=>!files.has(p))) throw new Error('Select only repository test files.');
    const binding=connectionFor(root);
    const head=null,branch=null;
    const record=result=>{
      if(!binding)return;
      try{recordTestEvidence(root,binding.repositoryId,{
        state:result?'completed':'failed',head,branch,paths:args.paths,
        ...(result?{summary:result.summary,cases:result.tests.slice(0,100).map(({file,name,status})=>({file,name,status})),
          incomplete:result.runs.some(run=>run.timedOut||!run.passed&&!run.results.some(test=>test.status==='failed')),
          script:result.script||''}:{}),
        completedAt:new Date().toISOString(),
      });}catch{/* Test results stay available to the caller even if evidence disk is unavailable. */}
    };
    try{
      const result=await runTests(root,{paths:args.paths,timeoutMs:Number(args.timeoutMs)||120000},event=>emit(root,event));
      record(result);
      return result;
    }catch(error){record(null);throw error;}
  }
  if (name === 'list_source_files') return listSourceFiles(root);
  if (name === 'get_feature_mini_spec') return await featureMiniSpec(root, String(args.entity || ''));
  if (name === 'review_assignment') {
    const binding=connectionFor(root);
    if(!binding)return {available:false,reason:'repository_not_connected'};
    const assignments=new ReviewHandoffs(root,binding.repositoryId);
    const assignment=args.assignmentId?assignments.get(args.assignmentId):assignments.latest();
    if(!assignment)return {available:false,repositoryId:binding.repositoryId,reason:'no_review_handoff'};
    const findings=assignments.getFindings(assignment.id);
    return {available:true,repositoryId:binding.repositoryId,assignment:{...assignment,findings:findings?.findings||[],
      ...(findings?.summary?{findingsSummary:findings.summary}:{}),...(findings?.publishedAt?{findingsPublishedAt:findings.publishedAt}:{})}};
  }
  if (name === 'publish_review_findings') {
    const binding=connectionFor(root);
    if(!binding)throw Error('repository_not_connected');
    if(typeof args.assignmentId!=='string'||!args.assignmentId)throw Error('assignment_required');
    const record=new ReviewHandoffs(root,binding.repositoryId).publishFindings(args.assignmentId,{
      findings:args.findings,summary:args.summary,reviewer:args.reviewer,
    });
    return {published:true,assignmentId:record.assignmentId,repositoryId:record.repositoryId,
      findings:record.findings,summary:record.summary||null,reviewer:record.reviewer||null,publishedAt:record.publishedAt};
  }
  throw new Error('unknown_tool:' + name);
}

export function codeForestApi() {
  return {
    name: 'codeforest-api',
    configureServer(server) {
      server.httpServer?.once('close', ()=>{closeViews();releaseIndexes();});
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        // One-release compatibility for already-loaded DSH surfaces and adapters.
        if (url.pathname.startsWith('/api/deepgraph/')) {
          url.pathname = '/api/codeforest/' + url.pathname.slice('/api/deepgraph/'.length);
        }
        if (!url.pathname.startsWith('/api/codeforest/')) { next(); return; }
        // The native Harness Surface runs on the Harness origin and calls this loopback service.
        const origin = req.headers.origin;
        if (origin && !/^(?:https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?|(?:dsh|app|deepseek):\/\/[\w.-]+|dsh-app:\/\/app)$/.test(origin)) {
          send(res,403,{error:'Unrecognized workspace origin'}); return;
        }
        if (origin) res.setHeader('access-control-allow-origin',origin);
        res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
        res.setHeader('access-control-allow-headers', 'content-type, x-codeforest-view, mcp-protocol-version, mcp-session-id');
        if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
        try {
          if(url.pathname==='/api/codeforest/workbench.js'&&req.method==='GET'){
            const bytes=await workbenchAsset();
            res.setHeader('content-type','text/javascript; charset=utf-8');
            res.setHeader('cache-control','no-store');
            res.setHeader('x-content-type-options','nosniff');
            res.end(bytes);return;
          }
          const asset=url.pathname.match(/^\/api\/codeforest\/editor\/(main\.css|(?:main|typescript|editor|html|json|css)\.js)$/);
          if(asset&&req.method==='GET'){
            const bytes=await editorAsset(asset[1]);
            res.setHeader('content-type',asset[1].endsWith('.css')?'text/css':'text/javascript');
            res.setHeader('cache-control','private, max-age=1800');res.end(bytes);return;
          }
          if(url.pathname==='/api/codeforest/image'&&req.method==='GET'){
            const image=readImage(rootOf({},url),url.searchParams.get('file'));
            res.setHeader('x-content-type-options','nosniff');res.setHeader('content-type',image.mime);res.end(image.bytes);return;
          }
          if(url.pathname==='/api/codeforest/editor'&&req.method==='GET'){
            const root=rootOf({},url);
            await prepareInventory(root);
            send(res,200,readEditor(root,url.searchParams.get('file')));return;
          }
          if(url.pathname==='/api/codeforest/editor'&&req.method==='POST'){
            const root=rootOf({},url);
            if(!origin||!(origin==='http://'+req.headers.host||/^(?:(?:dsh|app|deepseek):\/\/[\w.-]+|dsh-app:\/\/app)$/.test(origin))
              ||!url.searchParams.has('repo')||!connectedView(root,req.headers['x-codeforest-view'])
              ||!req.headers['content-type']?.startsWith('application/json')){
              send(res,403,{error:'Open this worktree in the local CodeForest view to edit.'});return;
            }
            const request=await body(req,12_500_000);
            await prepareInventory(root);
            if(request.action==='save'){
              const saved=saveEditor(root,request),snapshot=knowledge(root);
              const persistence=syncGraphPaths(root,[saved.file],snapshot);
              const effects=await runGraphRail(root,[saved.file],{inventorySnapshot:snapshot});
              const facts=persistGraphEffects(root,effects);
              emit(root,{...effects,kind:'graph-rail',phase:effects.ok?'complete':'error',id:Date.now(),startedAt:Date.now(),endedAt:Date.now(),paths:[saved.file],persistence:facts});
              send(res,200,{...saved,persistence,facts});return;
            }
            if(request.action==='create'){
              const created=createPage(root,request.name),snapshot=knowledge(root),persistence=syncGraphPaths(root,[created.file],snapshot);
              send(res,200,{...created,persistence});return;
            }
            if(request.action==='python'){send(res,200,await analyzePython(root,{...request,action:request.operation}));return;}
            throw Error('Unknown editor action.');
          }
          if (url.pathname === '/api/codeforest/connection-health' && req.method==='GET') {
            let report;
            try{
              const status=JSON.parse(fs.readFileSync(path.join(connectionHome,'status.json'),'utf8'));
              const fields=['host','chatgpt','liquidaity','tunnel','provider','connectedCoders','sourceCurrent','revision','lastExternalRequest'];
              report=Date.now()-status.checkedAt*1000<90000?Object.fromEntries(fields.map(k=>[k,status[k]])):{monitor:'check expired'};
            }catch{report={monitor:fs.existsSync(path.join(connectionHome,'gateway.json'))?'unavailable':'local'};}
            send(res,200,report);return;
          }
          if (url.pathname === '/api/codeforest/build') {
            send(res,200,buildInfo());return;
          }
          if (url.pathname === '/api/codeforest/graph-store' && req.method === 'GET') {
            send(res,200,graphStoreSummary(rootOf({},url)));return;
          }
          if (url.pathname === '/api/codeforest/graph-rail' && req.method === 'GET') {
            send(res,200,readGraphEffects(rootOf({},url)));return;
          }
          if (url.pathname === '/api/codeforest/graph-sync' && req.method === 'POST') {
            send(res,200,reconcileGraphStore(rootOf({},url)));return;
          }
          if (url.pathname === '/api/codeforest/health') {
            send(res, 200, { product: 'CodeForest', pid: process.pid, host: process.release.name });
            return;
          }
          if (url.pathname === '/api/codeforest/repo' && req.method === 'GET') {
            const active = activeRepository();
            const root = rootOf({}, url);
            send(res, 200, { root, name: path.basename(root), source: root !== active.root ? 'explicit' : active.source,
              exampleRoot:active.root, codeForestRoot:repositoryFor(fileURLToPath(new URL("../..",import.meta.url))), codegraphProject: codegraphProjectName(root) });
            return;
          }
          if (url.pathname === '/api/codeforest/index' && req.method === 'POST') {
            const root = rootOf({}, url);
            if (!req.headers['content-type']?.startsWith('application/json')) { send(res, 415, {error: 'Expected JSON'}); return; }
            const { full } = await body(req);
            const result=await openIndex(root, true, full === true);
            await prepareInventory(root,true);
            send(res, 200, result);
            return;
          }
          if (url.pathname === '/api/codeforest/codegraph-layout' && req.method === 'GET') {
            const root = rootOf({}, url);
            const layout = await codegraphLayout(root, Number(url.searchParams.get('maxNodes')) || undefined, url.searchParams.get('refresh') === '1');
            const allowed=new Set((await prepareInventory(root)).inventory.map(f=>f.file));
            const nodes=layout.nodes.filter(n=>!n.file_path ? false : allowed.has(n.file_path.replaceAll('\\','/')));
            const ids=new Set(nodes.map(n=>n.id));
            const edges=layout.edges.filter(e=>ids.has(e.source)&&ids.has(e.target));
            send(res,200,{nodes,edges,project:layout.project,total_nodes:layout.total_nodes,repo:root});
            return;
          }
          if (url.pathname === '/api/codeforest/assessments' && req.method === 'POST') {
            const payload = await body(req);
            send(res, 200, startAssessment(rootOf({ repo: payload.repo }, url), { refresh: payload.refresh !== false }));
            return;
          }
          const assessment = url.pathname.match(/^\/api\/codeforest\/assessments\/([^/]+)$/);
          if (assessment && req.method === 'GET') {
            const value = getAssessment(decodeURIComponent(assessment[1]));
            if (!value) { send(res, 404, { error: 'assessment_not_found' }); return; }
            send(res, 200, value); return;
          }
          const assessmentCancel = url.pathname.match(/^\/api\/codeforest\/assessments\/([^/]+)\/cancel$/);
          if (assessmentCancel && req.method === 'POST') {
            const value = cancelAssessment(decodeURIComponent(assessmentCancel[1]));
            if (!value) { send(res, 404, { error: 'assessment_not_found' }); return; }
            send(res, 200, value); return;
          }
          if (url.pathname === '/api/codeforest/entities' && req.method === 'GET') {
            send(res, 200, { ...listEntities(rootOf({}, url)), repoState: activeRepository() });
            return;
          }
          if (url.pathname === '/api/codeforest/entity' && req.method === 'GET') {
            const names = [...new Set([...url.searchParams.getAll('entities'), ...url.searchParams.getAll('entity')].flatMap(v => v.split(',')).map(v => v.trim()).filter(Boolean))];
            const root = rootOf({}, url);
            const bundle = getEntity(root, names);
            // Knowledge renders immediately; the measured structural evidence loads separately.
            if (url.searchParams.get('structural') === '1') {
              send(res, 200, { ...bundle, structural: await structuralDependencies(root, bundle.code.map(entry => entry.file)) });
            } else {
              send(res, 200, bundle);
            }
            return;
          }
          if (url.pathname === '/api/codeforest/docs' && req.method === 'GET') {
            send(res, 200, listDocuments(rootOf({}, url)));
            return;
          }
          if (url.pathname === '/api/codeforest/source' && req.method === 'GET') {
            const root = rootOf({}, url);
            const file = String(url.searchParams.get('file') || '');
            const from = Number(url.searchParams.get('startLine')) || 1;
            const to = Number(url.searchParams.get('endLine')) || 0;
            try { send(res, 200, readSource(root, file, from, to)); } catch (error) {
              const message = String(error?.message || error);
              send(res, message === 'file_too_large' ? 413 : message === 'invalid_file' ? 400 : 404, { error: message });
            }
            return;
          }
          if(req.method==='GET'&&url.pathname==='/api/codeforest/git/refs'){
            send(res,200,gitRefs(rootOf({},url)));return;
          }
          if(req.method==='GET'&&url.pathname==='/api/codeforest/git/review'){
            const root=rootOf({},url);
            const status=compareGit(root,url.searchParams.get('base'),await pollStatus(root));
            const file=url.searchParams.get('path');
            send(res,200,file?reviewFile(root,file,status):status);return;
          }
          if (url.pathname === '/api/codeforest/git/status' && req.method === 'GET') {
            send(res, 200, await pollStatus(rootOf({}, url))); return;
          }
          if (url.pathname === '/api/codeforest/git/diff' && req.method === 'GET') {
            send(res, 200, gitDiff(rootOf({},url),url.searchParams.get('path'))); return;
          }
          if (url.pathname === '/api/codeforest/git/log' && req.method === 'GET') {
            send(res, 200, { commits: gitLog(rootOf({}, url), Number(url.searchParams.get('limit')) || 10) }); return;
          }
          if (url.pathname === '/api/codeforest/audit' && req.method === 'GET') {
            send(res, 200, auditRepository(rootOf({}, url))); return;
          }
          if (url.pathname === '/api/codeforest/files' && req.method === 'GET') {
            send(res, 200, listSourceFiles(rootOf({}, url))); return;
          }
          if (url.pathname === '/api/codeforest/mini-spec' && req.method === 'GET') {
            send(res, 200, await featureMiniSpec(rootOf({}, url), String(url.searchParams.get('entity') || ''), {
              structural: url.searchParams.get('structural') !== '0',
            })); return;
          }
          if (url.pathname === '/api/codeforest/graph' && req.method==='GET') {
            const root=rootOf({},url);
            await prepareInventory(root,url.searchParams.get('refresh')==='1');
            send(res,200,repositoryGraph(root));return;
          }
          if (url.pathname === '/api/codeforest/connected-coder' && req.method==='POST'){
            if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin||'')||origin!=='http://'+req.headers.host||
              !url.searchParams.has('repo')||!req.headers['content-type']?.startsWith('application/json')){
              send(res,403,{error:'Use the local CodeForest Inspector.'});return;
            }
            const root=rootOf({},url);
            if(!connectedView(root,req.headers['x-codeforest-view'])){send(res,403,{error:'Reopen the graph.'});return;}
            const {action,requestId,answer}=await body(req,12000);
            try{send(res,200,{coder:await localConnection(root,{action,requestId,answer})});}
            catch(e){send(res,503,{error:/^[a-z_]+$/.test(e.message)?e.message:'Agent connection unavailable.'});}
            return;
          }
          if (url.pathname === '/api/codeforest/dsh-surface' && req.method === 'POST') {
            if (!origin) { send(res, 403, { error: 'opensurface_origin_required' }); return; }
            const root=rootOf({},url),payload=await body(req,4096);
            try{
              rememberOpenDshSurface(root,payload.token,payload.sessionId??null);
              send(res,200,{ok:true});
            }catch(e){
              send(res,400,{error:/^[a-z_]+$/.test(e.message)?e.message:'invalid_surface'});
            }
            return;
          }
          if (url.pathname === '/api/codeforest/events' && req.method==='GET') {
            openView(rootOf({},url),url.searchParams.get('view'),res);return;
          }
          if (url.pathname === '/api/codeforest/activity' && req.method==='GET') {
            send(res,200,{ok:true,work:getWorkspaceActivity(rootOf({},url))});return;
          }
          if (url.pathname === '/api/codeforest/activity/publish' && req.method==='POST') {
            const payload=await body(req,800000);
            if(!payload.source||typeof payload.source.id!=='string'||!payload.source.id){
              send(res,400,{error:'activity_source_required'});return;
            }
            const root=rootOf(payload,url);
            publishWorkspaceActivity(root,payload.source,payload.work??null);
            emit(root,{kind:'activity',work:getWorkspaceActivity(root)});
            send(res,202,{ok:true});return;
          }
          if (url.pathname === '/api/codeforest/activity/hooks' && req.method==='POST') {
            if(origin||!req.headers['content-type']?.startsWith('application/json')){
              send(res,403,{error:'Codex activity hooks are local process events.'});return;
            }
            const event=await body(req,128000);
            if(typeof event.repo!=='string'||!event.repo){send(res,400,{error:'repo is required'});return;}
            const root=openWorkspaceFor(event.repo)||rootOf(event,url),work=recordHookActivity(root,event);
            if(!work){send(res,202,{ok:true,ignored:true});return;}
            publishWorkspaceActivity(root,{id:'codex-hooks',label:'Codex',kind:'codex'},work);
            emit(root,{kind:'activity',work:getWorkspaceActivity(root)});
            send(res,202,{ok:true,active:work.active});return;
          }
          if (url.pathname === '/api/codeforest/selection' && req.method==='POST') {
            send(res,200,{ok:reportSelection(rootOf({},url),await body(req))});return;
          }
          if (url.pathname === '/api/codeforest/tests/run' && req.method === 'POST') {
            const payload = await body(req);
            const root = rootOf({},url);
            const result=await callTool('run_tests',{repo:root,paths:payload.paths,timeoutMs:payload.timeoutMs});
            send(res,200,result);return;
          }
          if (url.pathname === '/api/codeforest/mcp' && req.method === 'POST') {
            const m = await body(req);
            if(m.method==='ping'){send(res,200,{jsonrpc:'2.0',id:m.id,result:{}});return;}
            if (m.method === 'initialize') {
              send(res, 200, { jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'codeforest', title: 'CodeForest', version: '1.2.0' }, instructions: 'CodeForest. Pass the absolute selected folder as repo. Use CBM for discovery and focus_files to record scope. Checkboxes do not grant permission. Review reported activity and test evidence; Git comparisons are optional and explicit.' } });
              return;
            }
            if (m.method && String(m.method).startsWith('notifications/')) { res.statusCode = 202; res.end(); return; }
            if (m.method === 'tools/list') {
              const catalog = tools.map(([name, description, properties]) => ({
                name, description, inputSchema: { type: 'object', properties, additionalProperties: true },
                annotations: toolAnnotations(name),
              }));
              send(res, 200, { jsonrpc: '2.0', id: m.id, result: { tools: catalog } });
              return;
            }
            if (m.method === 'tools/call') {
              try {
                const result = await callTool(m.params?.name, m.params?.arguments || {});
                const text = JSON.stringify(result);
                send(res, 200, { jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: text.length > 120000 ? JSON.stringify({truncated:true,characters:text.length,detail:'Request a smaller selection or page.',excerpt:text.slice(0,100000)}) : text }] } });
              } catch (error) {
                send(res, 200, { jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: String(error?.message || error) }] } });
              }
              return;
            }
            send(res, 200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
            return;
          }
          // Semantic index endpoints
          if (url.pathname === '/api/codeforest/semantic-index/status' && req.method === 'GET') {
            const root = rootOf({}, url);
            send(res,200,semanticIndexStatus(root));return;
          }
          if (url.pathname === '/api/codeforest/semantic-index/build' && req.method === 'POST') {
            const index=await loadOrBuildIndex(rootOf({},url),true);
            send(res,200,{ok:true,stats:index.stats,buildTimeMs:index.buildTimeMs});return;
          }
          if (url.pathname === '/api/codeforest/semantic-index/select' && req.method === 'POST') {
            const payload = await body(req);
            const root = rootOf({}, url);
            const index = await loadOrBuildIndex(root);
            const names = Array.isArray(payload.entities) ? payload.entities : [payload.entity].filter(Boolean);
            const selection = selectEntities(index, names);
            send(res, 200, { entities: names, fileIds: selection.fileIds, testIds: selection.testIds, docIds: selection.docIds, skillIds: selection.skillIds, structuralEdges: selection.structuralEdges });
            return;
          }
          if (url.pathname === '/api/codeforest/semantic-index/file' && req.method === 'GET') {
            const root = rootOf({}, url);
            const file = String(url.searchParams.get('file') || '');
            const index = await loadOrBuildIndex(root);
            const structural = getFileStructuralConnections(index, file);
            const git = getFileGitStatus(index, file);
            const entities = getEntityAtFile(index, file);
            send(res, 200, { file, structural, git, entities });
            return;
          }
          if (url.pathname === '/api/codeforest/semantic-index/tests' && req.method === 'GET') {
            const root = rootOf({}, url);
            const entity = String(url.searchParams.get('entity') || '');
            const index = await loadOrBuildIndex(root);
            const testFiles = getAssociatedTests(index, entity);
            send(res, 200, { entity, testFiles });
            return;
          }
          if (url.pathname === '/api/codeforest/semantic-index/structural' && req.method === 'GET') {
            const root = rootOf({}, url);
            const file = String(url.searchParams.get('file') || '');
            const index = await loadOrBuildIndex(root);
            const edges = getFileStructuralConnections(index, file);
            send(res, 200, { file, edges });
            return;
          }
          // Test evidence with semantic index
          if (url.pathname === '/api/codeforest/tests/evidence' && req.method === 'POST') {
            const payload = await body(req);
            const root = rootOf({}, url);
            const entity = String(payload.entity || '');
            const index = await loadOrBuildIndex(root);
            const testFiles = getAssociatedTests(index, entity);
            if (!testFiles.length) { send(res, 200, { entity, tests: [], message: 'no_associated_tests' }); return; }
            const result = await runTests(root, { paths: testFiles, timeoutMs: Number(payload.timeoutMs) || 180000 },event=>emit(root,event));
            send(res, 200, { entity, testFiles, result });
            return;
          }
          next();
        } catch (error) {
          if (!res.headersSent) send(res, 400, { error: String(error?.message || error) });
          else res.end();
        }
      });
    },
  };
}

export { tools as codeForestTools, callTool as callCodeForestTool, knowledge };

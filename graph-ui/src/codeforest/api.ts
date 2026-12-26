// Entity: CodeGraph
// Relationship: Binds graph and source requests to the worktree selected in this view.
// CodeForest pins every workspace request to the repository resolved when the view opens.

export type EntitySummary = {
  name: string;
  description?:string;
  page?:string;
  codeCount: number;
  testCount: number;
  docCount: number;
  skillCount?: number;
};

export type Relationship = { entity: string; relationship: string };

export type CodeFileEntry = {
  file: string;
  relationship?: string;
  entities: string[];
  relationships?: Relationship[];
  linkedFiles?: string[];
};

export type TestEntry = {
  file: string;
  entities?: string[];
  linkedFiles?: string[];
  relationship?: string;
};

export type DocEntry = {
  file: string;
  kind: 'doc' | 'skill';
  entities: string[];
  source?: string;
  lines?: number[];
  count?: number;
};

export type EntityDetail = {
  name: string;
  description?:string;
  page?:string;
  code: Array<{ file: string; relationship: string }>;
  tests: TestEntry[];
  docs: DocEntry[];
};

export type EntityBundle = {
  requested: string[];
  missing: string[];
  entities: EntityDetail[];
  code: CodeFileEntry[];
  tests: TestEntry[];
  docs: DocEntry[];
  structural?: {
    project: string;
    error?: string;
    edges: Array<{ source: string; target: string; calls: number; imports: number; kind: string; count: number; additional?:number; nativeTypes?:string[]; evidence?:string[] }>;
    metrics?: Record<string, {
      incoming: number; outgoing: number; uniqueNeighbours: number; centrality: number; lines: number;
      normalized: { incoming: number; outgoing: number; centrality: number; lines: number };
      mass: number;
    }>;
  };
};

export type DocCatalogEntry = {
  file: string;
  kind: 'doc' | 'skill';
  entities: string[];
  files: string[];
  literalMentions: string[];
  missing: string[];
};

export type DocCatalog = {
  repo: string;
  counts: { docs: number; skills: number };
  docs: DocCatalogEntry[];
};

export type RepoInfo = {
  codeForestRoot?: string;
  exampleRoot?:string;
  root: string;
  name: string;
  source: string;
  branch?: string;
  head?: string;
  codegraphProject?: string;
};

export type Proposal = {files:string[];tests:string[];entities:string[];startCommit:string;preexisting:string[]|null};
export type GitEntry = {
  worktree?:string;
  code: string;
  path: string;
  from?: string;
  staged: boolean;
  untracked: boolean;
  deleted: boolean;
  stamp?: string;
};

export type GitStatus = {
  total?: number;
  excluded?: number;
  root: string;
  branch: string;
  upstream: string;
  ahead: number;
  behind: number;
  head: string;
  headSubject: string;
  base?:string;
  subject?:string;
  remote: string;
  entries: GitEntry[];
  clean: boolean;
};

export type GitDiff = { path: string; diff: string; truncated: boolean };
export type GitCommit = { hash: string; date: string; subject: string };

export type SourceFile = {
  file: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  content: string;
  truncated: boolean;
};

declare global {
  interface Window { __CODEFOREST_API_BASE__?: string }
}

export type WorkspaceHost = {
  repositories: readonly {id:string;label:string}[];
  read: (repositoryId:string, resource:string, query:URLSearchParams, signal?:AbortSignal)=>Promise<unknown>;
  inspectFile?: (repositoryId:string, file:string)=>Promise<void>;
  watchGit?: boolean;
  editorOrigin?: string;
};

let host:WorkspaceHost|undefined;
export function bindWorkspaceHost(value:WorkspaceHost, repositoryId:string) {
  host=value;
  bindWorkspace(repositoryId);
}
export function clearWorkspaceHost(){host=undefined;}
export function workspaceHost(){return host;}

let workspace = typeof window !== 'undefined' && !window.__CODEFOREST_API_BASE__
  ? new URLSearchParams(window.location.search).get('repo') || '' : '';

if(!workspace)try{workspace=localStorage.getItem('codeforest.lastRepository')||'';}catch{/* optional */}
export function bindWorkspace(root: string) { workspace = root; }
export function workspaceRoot() { return workspace; }

export function apiUrl(url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  const base = (typeof window !== 'undefined' && window.__CODEFOREST_API_BASE__) || '';
  const suffix = workspace && url.startsWith('/api/codeforest/') && !/[?&]repo=/.test(url)
    ? `${url.includes('?') ? '&' : '?'}repo=${encodeURIComponent(workspace)}` : '';
  return base + url + suffix;
}

export async function apiGet<T>(url: string,signal?:AbortSignal): Promise<T> {
  if(host){
    const prefix='/api/codeforest/';
    if(!url.startsWith(prefix))throw Error('Workspace resource unavailable.');
    const resource=new URL(url,'https://codeforest.invalid');
    const requested=resource.searchParams.get('repo')||workspace;
    if(!host.repositories.some(repo=>repo.id===requested))throw Error('Repository unavailable.');
    resource.searchParams.delete('repo');
    return host.read(requested,resource.pathname.slice(prefix.length),resource.searchParams,signal) as Promise<T>;
  }
  const response = await fetch(apiUrl(url),{signal});
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const body = await response.json() as { error?: string };
      if (body?.error) detail = body.error;
    } catch { /* non-JSON error body */ }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export const enc = encodeURIComponent;

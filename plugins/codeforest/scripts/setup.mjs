// Entity: Application Startup
// Relationship: Installs a curated Git example from explicit source paths without copying working data or other repositories.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const plugin=fileURLToPath(new URL('..',import.meta.url));
const home=path.resolve(process.argv[2]||process.env.CODEFOREST_HOME||path.join(plugin,'../..'));
const root=home;
const base=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share'),'CodeForest');
const example=path.resolve(process.env.CODEFOREST_EXAMPLE||path.join(base,'example'));
if(!fs.existsSync(path.join(root,'graph-ui/server/launch.mjs')))throw Error('Provide the CodeForest development checkout.');
const files=[
  "graph-ui/server/active-repo.mjs",
  "graph-ui/server/assessment.mjs",
  "graph-ui/server/build-info.mjs",
  "graph-ui/server/codegraph-session.mjs",
  "graph-ui/server/cf_pytest_reporter.py",
  "graph-ui/server/codegraph.mjs",
  "graph-ui/server/codeforest-api.mjs",
  "graph-ui/server/editor-assets.mjs",
  "graph-ui/server/editor.mjs",
  "graph-ui/server/features.mjs",
  "graph-ui/server/git-tools.mjs",
  "graph-ui/server/knowledge.mjs",
  "graph-ui/server/launch.mjs",
  "graph-ui/server/node-reporter.mjs",
  "graph-ui/server/python-intelligence.py",
  "graph-ui/server/semantic-index.mjs",
  "graph-ui/server/structural.mjs",
  "graph-ui/server/test-reporter.mjs",
  "graph-ui/server/test-runner.mjs",
  "graph-ui/server/visual.mjs",
  "graph-ui/integrations/dsh/src/client/index.tsx",
  "graph-ui/integrations/dsh/src/client/surface-root.tsx",
  "graph-ui/integrations/dsh/src/client/workspace-lifecycle.ts",
  "graph-ui/integrations/dsh/src/index.ts",
  "graph-ui/src/codeforest/edgeExposure.ts",
  "graph-ui/src/codeforest/edgeExposure.test.ts",
  "graph-ui/src/codeforest/review.ts",
  "graph-ui/src/codeforest/review.test.ts",
  "graph-ui/tests/scaffold/comparison.test.mjs",
  "graph-ui/src/codeforest/ChangesView.tsx",
  "graph-ui/src/codeforest/CodeForestApp.tsx",
  "graph-ui/src/codeforest/GraphCanvas.tsx",
  "graph-ui/src/codeforest/GraphNavigation.tsx",
  "graph-ui/src/codeforest/GraphPanels.tsx",
  "graph-ui/src/codeforest/GraphPaperBackground.tsx",
  "graph-ui/src/codeforest/ImpactPanel.tsx",
  "graph-ui/src/codeforest/Inspector.tsx",
  "graph-ui/src/codeforest/LiquidFilmSettings.tsx",
  "graph-ui/src/codeforest/RepositoryEditor.tsx",
  "graph-ui/src/codeforest/RightGlassDrawer.tsx",
  "graph-ui/src/codeforest/SettingsView.tsx",
  "graph-ui/src/codeforest/SpecView.tsx",
  "graph-ui/src/codeforest/TestsView.tsx",
  "graph-ui/src/codeforest/Wiki.tsx",
  "graph-ui/src/codeforest/WorkspaceLayout.tsx",
  "graph-ui/src/codeforest/api.ts",
  "graph-ui/src/codeforest/codeforestPreferences.ts",
  "graph-ui/src/codeforest/editorSupport.ts",
  "graph-ui/src/codeforest/fileLayout.ts",
  "graph-ui/src/codeforest/graphModel.test.ts",
  "graph-ui/src/codeforest/graphModel.ts",
  "graph-ui/src/codeforest/liquidFilm.ts",
  "graph-ui/src/codeforest/relationships.test.ts",
  "graph-ui/src/codeforest/relationships.ts",
  "graph-ui/src/codeforest/repositoryGraph.ts",
  "graph-ui/src/codeforest/theme.ts",
  "graph-ui/src/codeforest/useSignals.ts",
  "graph-ui/src/codeforest/verification.ts",
  "graph-ui/src/main.tsx",
  "graph-ui/tests/scaffold/entity-discovery.test.mjs",
  "graph-ui/tests/scaffold/repository-editor.test.mjs",
  "docs/entities/codegraph.md",
  "docs/entities/relationship-exploration.md",
  "docs/entities/verification-impact.md",
  "docs/entities/change-review.md",
  "docs/entities/source-editing.md",
  "docs/entities/entity-wiki.md",
  "docs/entities/application-shell.md",
  "docs/entities/application-startup.md",
  "docs/entities/repository-selection.md",
  "docs/entities/agent-integration.md",
  "docs/entities/index.md",
  "docs/overview.md",
  "LICENSE"
];
for(const name of files)if(!fs.lstatSync(path.join(root,name)).isFile())throw Error('Missing source '+name);
if(fs.existsSync(example))throw Error('Example exists. Preserve its edits or set CODEFOREST_EXAMPLE to a new folder.');
fs.mkdirSync(example,{recursive:true});
function put(file,bytes){
  const dest=path.join(example,file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes,{flag:'wx'});
}
for(const name of files){
  let source=fs.readFileSync(path.join(root,name),'utf8');
  if(name.startsWith('docs/'))source=source.split('\n').filter(line=>!line.includes('](../../graph-ui/')||files.some(f=>line.includes('](../../'+f+')'))).join('\n');
  put(name,source);
}
for(const skill of ['codegraphing','codeforest'])put('skills/'+skill+'/SKILL.md',fs.readFileSync(path.join(plugin,'skills',skill,'SKILL.md')));
put('.gitignore','node_modules/\n.venv/\n*.log\n');
put('.cbmignore','node_modules/**\n.venv/**\n.env*\n');
const pkg=JSON.parse(fs.readFileSync(path.join(root,'graph-ui/package.json'),'utf8'));
put('graph-ui/package.json',JSON.stringify({name:'codeforest-example',type:'module',private:true,
  scripts:{test:'node --test tests/scaffold/*.test.mjs','test:unit':'vitest run src/codeforest'},devDependencies:{vitest:pkg.devDependencies.vitest}},null,2)+'\n');
const git=(...args)=>execFileSync('git',['-C',example,'-c','core.autocrlf=false',...args],{stdio:'pipe',windowsHide:true});
git('init','-q','-b','main');git('add','--','.');git('-c','user.name=CodeForest','-c','user.email=example@localhost','-c','commit.gpgsign=false','commit','-qm','Install CodeForest source and architectural chapters');
const source=path.join(base,'source');
if(!fs.existsSync(source))fs.symlinkSync(home,source,process.platform==='win32'?'junction':'dir');
console.log(example);

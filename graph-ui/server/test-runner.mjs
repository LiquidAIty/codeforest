// Entity: Verification Impact
// Relationship: Dispatches explicit test paths to installed runners and reports completed cases and incomplete executions.
// Executes selected tests through the repository's existing runners, one runner per path family.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
const here=path.dirname(fileURLToPath(import.meta.url));
const reporter=path.join(here,'test-reporter.mjs');

const OUTPUT_LIMIT = 20_000;
const DETAIL_LIMIT = 4_000;
const VITEST_CONFIGS = ['vitest.config.ts', 'vitest.config.js', 'vitest.config.mts', 'vitest.config.mjs'];
const VITE_CONFIGS = ['vite.config.ts', 'vite.config.js', 'vite.config.mts', 'vite.config.mjs'];
const PYTHON_NAMES = [
  path.join('.venv', 'Scripts', 'python.exe'), path.join('.venv', 'bin', 'python'),
  path.join('venv', 'Scripts', 'python.exe'), path.join('venv', 'bin', 'python'),
];

const posix = value => String(value).replace(/\\/g, '/');
const exists = value => { try { fs.statSync(value); return true; } catch { return false; } };
const isFile = value => { try { return fs.statSync(value).isFile(); } catch { return false; } };
const isDir = value => { try { return fs.statSync(value).isDirectory(); } catch { return false; } };

function inside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function packageAt(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, '')); }
  catch { return null; }
}

function scriptsAt(pkg) {
  return pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
}

function dirsUp(start, root) {
  const boundary = path.resolve(root);
  let current = path.resolve(start);
  const dirs = [];
  if (!inside(boundary, current)) return dirs;
  for (let depth = 0; depth < 80; depth += 1) {
    dirs.push(current);
    if (current === boundary) break;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return dirs;
}

function nearest(start, root, pick) {
  for (const dir of dirsUp(start, root)) {
    const value = pick(dir);
    if (value) return { dir, value };
  }
  return null;
}

function testConfig(dir) {
  for (const name of [...VITEST_CONFIGS, ...VITE_CONFIGS]) {
    const file = path.join(dir, name);
    if (isFile(file)) return file;
  }
  return '';
}

function pythonAt(dir) {
  for (const name of PYTHON_NAMES) {
    const executable = path.join(dir, name);
    if (isFile(executable)) return executable;
  }
  return '';
}

function nearbyProjectDirs(root) {
  const dirs = [root];
  for (const group of ['apps', 'services', 'packages', 'client']) {
    const base = path.join(root, group);
    if (!isDir(base)) continue;
    dirs.push(base);
    try {
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (entry.isDirectory()) dirs.push(path.join(base, entry.name));
      }
    } catch { /* unreadable project folders are not runner evidence */ }
  }
  return dirs;
}

function pythonRunner(root, start = root) {
  for (const dir of dirsUp(start, root)) {
    const executable = pythonAt(dir);
    if (executable) return { executable, cwd: dir };
  }
  for (const dir of nearbyProjectDirs(root)) {
    const executable = pythonAt(dir);
    if (executable) return { executable, cwd: dir };
  }
  const configured = process.env.CODEFOREST_PYTHON;
  if (configured && isFile(configured)) return { executable: configured, cwd: root };
  return null;
}

function vitestEntryFor(root, start = root) {
  for (const dir of dirsUp(start, root)) {
    const candidate = path.join(dir, 'node_modules', 'vitest', 'vitest.mjs');
    if (isFile(candidate)) return candidate;
  }
  return '';
}

function vitestRunner(root, file) {
  const dir = path.dirname(path.resolve(root, file));
  const config = nearest(dir, root, testConfig);
  const entry = vitestEntryFor(root, dir) || vitestEntryFor(root, root);
  if (!entry) return null;
  return { kind: 'vitest', cwd: config?.dir || root, entry, config: config?.value || '' };
}

function nodeTestScriptAt(dir) {
  const scripts = scriptsAt(packageAt(dir));
  return Object.entries(scripts).find(([, command]) => /(^|\s)node\s+--test(\s|$)/.test(String(command)))?.[1] || '';
}

function nodeTestRunner(root, file) {
  const found = nearest(path.dirname(path.resolve(root, file)), root, dir => nodeTestScriptAt(dir) ? dir : '');
  if (!found) return null;
  return { kind: 'node-test', cwd: found.value };
}

function classifyTest(root, file) {
  const normalized = posix(file).replace(/^\.\//, '');
  const abs = path.resolve(root, normalized);
  if (!inside(root, abs) || abs === path.resolve(root)) throw new Error('invalid_test_path');
  if (/\.py$/i.test(normalized)) {
    const python = pythonRunner(root, path.dirname(abs));
    if (!python) throw new Error(`No existing pytest interpreter found for ${normalized}`);
    return { kind: 'pytest', cwd: python.cwd, executable: python.executable, rootRel: normalized };
  }
  const testDir=path.dirname(abs);
  for(const dir of dirsUp(testDir,root)){
    const pkg=packageAt(dir);
    const uses=String(pkg?.scripts?.test||'');
    const playwright=path.join(dir,'node_modules/@playwright/test/cli.js');
    if(isFile(playwright) && /(?:^|\/)(?:e2e|playwright)\//.test(normalized))return {kind:'playwright',entry:playwright,cwd:dir,rootRel:normalized};
    const jest=path.join(dir,'node_modules/jest/bin/jest.js');
    if(isFile(jest)&&/\bjest\b/.test(uses))return {kind:'jest',entry:jest,cwd:dir,rootRel:normalized};
  }
  const node = nodeTestRunner(root, normalized);
  if (node && /\.(?:test|spec)\.(?:[cm]?js|jsx)$/i.test(path.basename(normalized)) && (/(?:^|\/)tests\/scaffold\//.test(normalized) || !vitestRunner(root, normalized))) {
    return { ...node, rootRel: normalized };
  }
  const vitest = vitestRunner(root, normalized);
  if (vitest) return { ...vitest, rootRel: normalized };
  if (node) return { ...node, rootRel: normalized };
  throw new Error(`No existing test runner handles ${normalized}`);
}

function packageHasNodeTest(root) {
  return nearbyProjectDirs(root).some(dir => Boolean(nodeTestScriptAt(dir)));
}

/** What existing runners this repository can dispatch to. */
export function testRunnerInfo(root) {
  const pkg = packageAt(root);
  const scripts = scriptsAt(pkg);
  const names = Object.keys(scripts).filter(name => /^test($|:)/.test(name));
  const preferred = ['test:unit', 'test'].find(name => typeof scripts[name] === 'string');
  const script = preferred || names[0] || '';
  const command = script ? String(scripts[script]) : '';
  const vitestEntry = vitestEntryFor(root, root);
  const hasVitest = Boolean(vitestEntry);
  const hasPytest = Boolean(pythonRunner(root));
  const hasNodeTest = packageHasNodeTest(root);
  const runners = [];
  if (hasVitest) runners.push('vitest');
  if (hasPytest) runners.push('pytest');
  if (hasNodeTest) runners.push('node-test');
  const runner = runners.length === 1 ? runners[0] : runners.length > 1 ? 'mixed' : script ? 'package-script' : 'none';
  const commands = [];
  if (hasVitest) commands.push('vitest run');
  if (hasPytest) commands.push('python -m pytest');
  if (hasNodeTest) commands.push('node --test');
  return {
    root, script, command: runners.length > 1 ? commands.join(' · ') : command,
    runner, runners, vitestEntry, available: runners.length > 0 || Boolean(script),
  };
}

function execute(command, args, cwd, timeout, onReport) {
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(command, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONDONTWRITEBYTECODE:'1',PYTHONPATH:[here,process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),NO_COLOR: '1', FORCE_COLOR: '0' } });
    let output = '';
    let timedOut = false;
    const append = chunk => { output += String(chunk); if (output.length > 4_000_000) output = output.slice(-4_000_000); };
    createInterface({input:child.stdout}).on('line',line=>{
      if(line.startsWith('@@cf ')){
        try {onReport(JSON.parse(line.slice(5)));return;} catch { /* keep non-reporter output */ }
      }
      append(line+'\n');
    });
    child.stderr.on('data', append);
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* already gone */ }
    }, timeout);
    child.on('error', error => {
      clearTimeout(timer);
      resolve({ status: null, signal: '', timedOut, output: `${output}\n${String(error?.message || error)}`, durationMs: Date.now() - started });
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal: signal || '', timedOut, output, durationMs: Date.now() - started });
    });
  });
}

function clip(value, limit = DETAIL_LIMIT) {
  const text = String(value || '');
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function xmlDecode(value) {
  return String(value || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

function attrs(source) {
  const result = {};
  for (const match of String(source || '').matchAll(/([A-Za-z0-9_:-]+)="([^"]*)"/g)) result[match[1]] = xmlDecode(match[2]);
  return result;
}

function parseJunit(file, root, items) {
  let xml = '';
  try { xml = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const modules = new Map();
  for (const item of items) {
    const dotted = posix(path.relative(item.cwd, path.join(root, item.rootRel))).replace(/\.py$/i, '').replace(/\//g, '.');
    modules.set(dotted, item.rootRel);
  }
  const results = [];
  for (const match of xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const meta = attrs(match[1]);
    const body = match[2] || '';
    let status = 'passed';
    let message = '';
    if (/<failure\b/i.test(body)) {
      status = 'failed';
      const failure = body.match(/<failure\b[^>]*>([\s\S]*?)<\/failure>/i);
      message = clip(xmlDecode(failure?.[1] || attrs(body.match(/<failure\b([^>]*)/i)?.[1])?.message || 'Test failed.'));
    } else if (/<error\b/i.test(body)) {
      status = 'failed';
      const error = body.match(/<error\b[^>]*>([\s\S]*?)<\/error>/i);
      message = clip(xmlDecode(error?.[1] || attrs(body.match(/<error\b([^>]*)/i)?.[1])?.message || 'Test errored.'));
    } else if (/<skipped\b/i.test(body)) {
      status = 'skipped';
      const skipped = body.match(/<skipped\b([^>]*)/i);
      message = clip(attrs(skipped?.[1]).message || '');
    }
    results.push({
      file: modules.get(meta.classname) || meta.classname || '',
      name: meta.name || '(unnamed test)',
      fullName: [meta.classname, meta.name].filter(Boolean).join(' › '),
      status,
      durationMs: Math.round((Number(meta.time) || 0) * 1000),
      ...(message ? { message } : {}),
    });
  }
  return results;
}

function parseVitest(root, report) {
  if (!report || !Array.isArray(report.testResults)) return [];
  const results = [];
  for (const suite of report.testResults) {
    const relative = path.relative(root, suite.name || '');
    const file = posix(relative.startsWith('..') || path.isAbsolute(relative) ? suite.name : relative);
    const assertions = Array.isArray(suite.assertionResults) ? suite.assertionResults : [];
    if (!assertions.length && suite.status === 'failed') {
      results.push({
        file, name: 'Test file failed before individual tests ran', status: 'failed',
        message: clip(suite.message || 'The test file reported no individual tests.'),
      });
    }
    for (const assertion of assertions) {
      const raw = String(assertion.status || '').toLowerCase();
      const status = raw === 'passed' ? 'passed' : raw === 'failed' ? 'failed' : 'skipped';
      results.push({
        file,
        name: assertion.title || assertion.fullName || '(unnamed test)',
        fullName: assertion.fullName || [...(assertion.ancestorTitles || []), assertion.title].filter(Boolean).join(' › '),
        status,
        durationMs: Math.round(Number(assertion.duration) || 0),
        ...(assertion.failureMessages?.length ? { message: clip(assertion.failureMessages.join('\n')) } : {}),
      });
    }
  }
  return results;
}

function summarize(groups) {
  const results = groups.flatMap(group => group.results || []);
  const total = results.length;
  const passed = results.filter(item => item.status === 'passed').length;
  const failed = results.filter(item => item.status === 'failed').length;
  const skipped = results.filter(item => item.status === 'skipped').length;
  const timedOut = groups.some(group => group.timedOut);
  const firstFailure = groups.find(group => group.exitCode !== 0 || group.timedOut);
  const command = groups.map(group => group.command).join(' && ');
  const runner = groups.length === 1 ? groups[0].runner : groups.length > 1 ? 'mixed' : 'none';
  return {
    passed: groups.every(group => group.passed) && failed === 0 && !timedOut,
    runner, command,
    exitCode: firstFailure ? firstFailure.exitCode : 0,
    signal: firstFailure?.signal || '',
    timedOut, durationMs: groups.reduce((sum, group) => sum + group.durationMs, 0),
    output: groups.map(group => `$ ${group.command}\n${group.output}`).join('\n\n'),
    runs: groups.map(group => ({ ...group, files: group.files || (group.items || []).map(item => item.rootRel) })),
    tests: results,
    summary: { total, passed, failed, skipped },
  };
}

function groupKey(classification) {
  return [classification.kind, classification.cwd, classification.executable || '', classification.entry || '', classification.config || ''].join('\u0000');
}

async function runGroup(group, root, timeout, emit) {
  const started = Date.now();
  let temporary = '';
  try { temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'codeforest-tests-')); } catch { temporary = ''; }
  try {
    const paths = group.items.map(item => posix(path.relative(group.cwd, path.join(root, item.rootRel))));
    let command = process.execPath;
    let args;
    let label;
    let results = [];
    const streamed=[];
    const onReport=item=>{
      const target=item.file||item.coverage;
      if (!target)return;
      const file=posix(path.relative(root,path.resolve(group.cwd,target)));
      if (file.startsWith('../')||path.isAbsolute(file))return;
      if(item.coverage){emit({kind:'coverage',file,lines:item.lines,total:item.total});return;}
      if(!['running','passed','failed','skipped'].includes(item.status))return;
      const test={...item,file};
      if(test.status!=='running')streamed.push(test);
      emit({kind:'case',test});
    };
    const exec=()=>execute(command,args,group.cwd,timeout,onReport);
    if (group.kind === 'vitest' || group.kind === 'jest') {
      const reportFile = path.join(temporary, 'vitest.json');
      args = [group.entry, 'run'];
      if (group.config) args.push('--config', group.config);
      if(group.kind==='jest')args=[group.entry,'--runInBand','--json','--outputFile',reportFile,'--runTestsByPath',...paths];
      else args.push('--reporter=json','--reporter='+reporter, '--outputFile',reportFile,...paths);
      label = [group.kind, ...args.slice(1)].join(' ');
      const raw = await exec();
      let report = null;
      try { report = JSON.parse(fs.readFileSync(reportFile, 'utf8')); } catch { /* the run-level failure below remains truthful */ }
      results = report ? parseVitest(root, report) : streamed;
      const passed = raw.status === 0 && report?.success !== false && !results.some(item => item.status === 'failed');
      return {
        runner: group.kind, command: label, exitCode: raw.status, signal: raw.signal, timedOut: raw.timedOut,
        durationMs: raw.durationMs, passed, output: raw.output.length > OUTPUT_LIMIT ? raw.output.slice(-OUTPUT_LIMIT) : raw.output, results,
      };
    }
    if (group.kind === 'pytest') {
      const xmlFile = path.join(temporary, 'pytest.xml');
      command = group.executable;
      args = ['-m','pytest','-p','cf_pytest_reporter','-s','--tb=short', '-q', `--junitxml=${xmlFile}`, ...paths];
      label = ['python', '-m', 'pytest', ...paths].join(' ');
      const raw = await exec();
      results = streamed.length ? streamed : parseJunit(xmlFile, root, group.items.map(item => ({ ...item, cwd: group.cwd })));
      const passed = raw.status === 0 && !results.some(item => item.status === 'failed');
      return {
        runner: 'pytest', command: label, exitCode: raw.status, signal: raw.signal, timedOut: raw.timedOut,
        durationMs: raw.durationMs, passed, output: raw.output.length > OUTPUT_LIMIT ? raw.output.slice(-OUTPUT_LIMIT) : raw.output, results,
      };
    }
    if (group.kind === 'node-test' || group.kind === 'playwright') {
      command = process.execPath;
      args = group.kind==='playwright'?[group.entry,'test','--reporter='+reporter,...paths]:
        ['--test','--test-reporter='+pathToFileURL(path.join(here,'node-reporter.mjs')).href,...paths];
      label = ['node', ...args].join(' ');
      const raw = await exec();
      results = streamed;
      const passed = raw.status === 0 && !results.some(item => item.status === 'failed');
      return {
        runner: group.kind, command: label, exitCode: raw.status, signal: raw.signal, timedOut: raw.timedOut,
        durationMs: raw.durationMs, passed, output: raw.output.length > OUTPUT_LIMIT ? raw.output.slice(-OUTPUT_LIMIT) : raw.output, results,
      };
    }
    throw new Error(`No dispatcher for ${group.kind}`);
  } finally {
    if (temporary) { try { fs.rmSync(temporary, { recursive: true, force: true }); } catch { /* temp cache may remain locked on Windows */ } }
  }
}

/**
 * Run selected tests through their actual runners. Python goes to pytest; TypeScript and
 * JavaScript go to the nearest Vitest/Vite config; standalone node:test files go to Node.
 */
async function executeTests(root, { paths = [], timeoutMs = 120000, script = '' } = {}, emit) {
  const info = testRunnerInfo(root);
  if (!info.available && !paths.length) throw new Error(`no supported existing test runner configured (script: ${info.script || 'none'})`);
  const requested = Array.isArray(paths) ? paths.map(value => posix(String(value))).filter(Boolean) : [];
  if (!requested.length) {
    // Existing MCP callers may omit paths to run the repository's primary suite. Keep that
    // single-runner behavior; the mixed-runner dispatch below always requires explicit paths.
    const runner = info.runners.includes('vitest') ? 'vitest' : info.runners[0];
    if (!runner) throw new Error('no_existing_test_runner');
    const whole = runner === 'vitest'
      ? { kind: 'vitest', cwd: root, entry: info.vitestEntry, config: testConfig(root), items: [] }
      : runner === 'pytest'
        ? { kind: 'pytest', cwd: root, executable: pythonRunner(root).executable, items: [] }
        : { kind: 'node-test', cwd: root, items: [] };
    const duration = Math.max(5000, Math.min(300000, Number(timeoutMs) || 120000));
    return summarize([await runGroup(whole, root, duration, emit)]);
  }
  const groups = new Map();
  for (const file of requested) {
    const absolute = path.resolve(root, file);
    if (!inside(root, absolute) || absolute === path.resolve(root)) throw new Error('invalid_test_path');
    if (!inside(fs.realpathSync(root),fs.realpathSync(absolute)) || !/(?:[._-](?:spec|test)\.[^.]+$|(?:^|\/)test_[^/]+\.py$|_test\.py$)/i.test(file)) throw new Error('invalid_test_path');
    const classified = classifyTest(root, file);
    const key = groupKey(classified);
    if (!groups.has(key)) groups.set(key, { ...classified, items: [] });
    groups.get(key).items.push({ rootRel: classified.rootRel });
  }
  const duration = Math.max(5000, Math.min(300000, Number(timeoutMs) || 120000));
  const ordered = [...groups.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.cwd.localeCompare(b.cwd));
  const completed = [];
  for (const group of ordered) {
    const result = await runGroup(group, root, duration, emit);
    emit({kind:'group',files:group.items.map(i=>i.rootRel),result});
    completed.push({ ...result, files: group.items.map(item => item.rootRel) });
  }
  return { ...summarize(completed), script: script || info.script || '', runners: info.runners };
}

const running=new Map();
export async function runTests(root, options={}, emit=()=>{}) {
  if(running.has(root))throw new Error('Tests are already running for this repository.');
  running.set(root,true);
  try{
    emit({kind:'run-start',files:options.paths||[]});
    const result=await executeTests(root,options,emit);
    emit({kind:'run-end',result});
    return result;
  }catch(e){emit({kind:'run-error',message:e.message});throw e;}
  finally{running.delete(root);}
}

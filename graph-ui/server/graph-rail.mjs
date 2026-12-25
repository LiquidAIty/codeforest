// Entity: CodeGraph
// Relationship: Runs the Python source-fact rail for saved files and returns its typed effects to the existing graph service.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {knowledge} from './knowledge.mjs';
import {semanticIndexStatus} from './semantic-index.mjs';

const RAIL = fileURLToPath(new URL('./graph-rail.py', import.meta.url));
const MAX_OUTPUT = 6 * 1024 * 1024;

/**
 * The Python rail is a deterministic worker. It receives the current saved
 * paths and the eligible inventory, reads their real bytes and returns facts
 * with hashes and evidence. Persistence stays with graph-store.mjs.
 */
export function runGraphRail(root, paths, {timeoutMs = 30000, inventorySnapshot} = {}) {
  const k = inventorySnapshot ?? knowledge(root, true);
  const inventory = new Map(k.inventory.map(item => [item.file, item]));
  const examined = [...new Set(paths)].filter(file => {
    const clean = String(file || '').replaceAll('\\','/').replace(/^\.\//,'');
    return Boolean(clean) && !clean.startsWith('/') && !clean.split('/').includes('..');
  });
  const selected = examined
    .map(file => String(file).replaceAll('\\','/').replace(/^\.\//,''))
    .filter(file => inventory.has(file));
  if (!examined.length) return Promise.resolve({ok:true,root,examined:[],files:[],counts:{files:0,memberships:0,imports:0,exports:0,tests:0}});
  return new Promise(resolve => {
    const child = spawn('python', ['-I','-B', RAIL], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      windowsHide: true,
      stdio: ['pipe','pipe','pipe'],
    });
    let output = '', errors = '', done = false;
    const finish = value => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ok:false,error:'Python graph rail timed out.',files:[],counts:{files:0,memberships:0,imports:0,exports:0,tests:0}});
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output.length > MAX_OUTPUT) {
        child.kill();
        finish({ok:false,error:'Python graph rail returned more than its output bound.',files:[],counts:{files:0,memberships:0,imports:0,exports:0,tests:0}});
      }
    });
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk; });
    child.once('error', () => finish({ok:false,error:'Python graph rail could not start.',files:[],counts:{files:0,memberships:0,imports:0,exports:0,tests:0}}));
    child.once('close', code => {
      if (done) return;
      if (code !== 0) {
        finish({ok:false,error:'Python graph rail failed.',detail:errors.trim().slice(0,800),
          files:[],counts:{files:0,memberships:0,imports:0,exports:0,tests:0}});
        return;
      }
      try {
        const value = JSON.parse(output);
        if (value.tool !== 'codeforest-graph-rail' || !Array.isArray(value.files)) throw new Error('Invalid rail output.');
        value.ok = true;
        value.examined = examined.map(file => String(file).replaceAll('\\','/').replace(/^\.\//,''));
        value.root = root;
        value.codegraph = semanticIndexStatus(root);
        finish(value);
      } catch (error) {
        finish({ok:false,error:'Python graph rail returned invalid JSON.',detail:String(error?.message || error).slice(0,400),
          files:[],counts:{files:0,memberships:0,imports:0,exports:0,tests:0}});
      }
    });
    child.stdin.end(JSON.stringify({
      root,
      paths: selected,
      known: [...inventory.keys()],
      kinds: Object.fromEntries([...inventory].map(([file,item]) => [file,item.kind])),
    }));
  });
}

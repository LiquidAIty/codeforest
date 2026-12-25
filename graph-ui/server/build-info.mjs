// Entity: Application Startup
// Relationship: Compares the canonical application source digest with the linked Harness build.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.join(root, 'integrations/dsh/lib');
function digest(files) {
  const hash = createHash('sha256');
  for (const name of files.sort()) {
    hash.update(name.replaceAll('\\','/'));
    hash.update(fs.readFileSync(path.join(root,name),'utf8').replaceAll('\r\n','\n'));
  }
  return hash.digest('hex').slice(0,12);
}
function sourceVersion(){
  const sources = ['src/codeforest','src/codegraph-galaxy','integrations/dsh/src','src/vendor/engraphis'].flatMap(folder =>
    fs.readdirSync(path.join(root,folder),{recursive:true})
      .filter(file=>/\.(?:tsx?|css|js)$/.test(file) && !/\.test\./.test(file)).map(file=>path.join(folder,file)));
  return digest(sources);
}
const bundleVersion = ()=>digest(['integrations/dsh/lib/client.js','integrations/dsh/lib/index.js']);
const stamp = path.join(out,'codeforest.json');
export function buildInfo(){
  const release=path.join(root,'release.json');
  if(fs.existsSync(release))return {...JSON.parse(fs.readFileSync(release,'utf8')),standalone:true};
  const source=sourceVersion();
  try {
    const build=JSON.parse(fs.readFileSync(stamp,'utf8'));
    return {source,bundle:build.bundle,current:source===build.source&&bundleVersion()===build.bundle};
  } catch { return {source,current:false}; }
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  fs.writeFileSync(stamp, JSON.stringify({source:sourceVersion(),bundle:bundleVersion()},null,2)+'\n');
  console.log('CodeForest',buildInfo());
}

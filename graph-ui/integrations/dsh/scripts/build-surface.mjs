// Entity: Application Startup
// Relationship: Rebuilds this host adapter's client bundle with the host-supplied surface builder.
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const binary=process.env.DSH_REACT_SURFACE_BUILD||(process.platform==='win32'?'dsh-react-surface-build.exe':'dsh-react-surface-build');
const result=spawnSync(binary,['integrations/dsh'],{cwd:project,stdio:'inherit'});
if(result.error)process.stderr.write(binary+' unavailable. Install the DSH React surface builder or set DSH_REACT_SURFACE_BUILD.\n');
process.exit(result.status??1);

// Entity: Application Startup
// Relationship: Starts the loopback CodeForest service when the Harness loads the integration.
/** Host entry: starts the existing CodeForest loopback service when Harness loads this Surface plugin. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSelectionContext } from './selection-context.ts';
import { installDshBridge } from './dsh-bridge.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const graphUi = path.resolve(here, '..', '..', '..');
export const codeforestPort = 5288;
// Cordis only exposes services declared here on the plugin context. Without
// these injections, reading workingDirectory throws and prevents the bridge
// (the DeepSeek connection path) from ever starting.
export const inject = ['workingDirectory', 'sessionController', 'goals'];

export function apply(ctx: any): void {
  ctx.effect(() => {
    // Only the launcher belongs to the host. The shared workspace outlives a tab or model session.
    const node = process.env.DSH_NODE_EXECUTABLE || process.execPath;
    const launcher = spawn(node, [path.join(graphUi, 'server', 'launch.mjs')], {
      cwd: graphUi, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: 'ignore',
    });
    launcher.on('error', error => console.error('CodeForest launcher', error.message));
    return () => {};
  }, 'codeforest: local CodeForest workspace server');
  installSelectionContext(ctx);
  installDshBridge(ctx);
}

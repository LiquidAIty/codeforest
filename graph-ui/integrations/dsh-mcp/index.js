// Entity: CodeForest
// Relationship: Registers the CodeForest category working-set MCP endpoint exposed by the Lens plugin API.

export const name = 'codeforest-dsh-mcp';
export const inject = ['mcpManager'];

export function apply(ctx) {
  const server = {
    transport: 'streamable-http',
    url: 'http://127.0.0.1:5288/api/codeforest/mcp',
    toolLoading: 'on-demand',
  };
  ctx.mcpManager.register('codeforest', server);
  // Compatibility alias for already-installed DeepSeek Harness skills/sessions.
  ctx.mcpManager.register('deepgraph', server);
}

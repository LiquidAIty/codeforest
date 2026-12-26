// Entity: Application Shell
// Relationship: Defines colors and glass tokens for repository files, Entity nodes and Inspector controls.
// Green Cyberpunk tokens adapted from LiquidAIty's recovered graphVisualTokens.ts and
// CODE_GRAPH_PALETTE (knowledgeGraphProjection.ts). CodeForest-only; LiquidAIty is not modified.
export const CODE_GRAPH_PALETTE = Object.freeze({ green: '#60d995', emerald: '#2ba877', mint: '#98f3bd' } as const);
export const CODE_GRAPH_LAYER_COLOR = CODE_GRAPH_PALETTE.green;

export const GRAPH_THEME = Object.freeze({
  surface: {
    base: '#0B0E12',
    raised: '#11161D',
    border: 'rgba(167, 176, 186, 0.18)',
    text: '#F5F7FA',
    mutedText: '#A7B0BA',
    shadow: '0 16px 36px rgba(0, 0, 0, 0.28)',
  },
  accent: {
    primary: CODE_GRAPH_PALETTE.green,
    primarySoft: 'rgba(96, 217, 149, 0.1)',
    primaryBorder: 'rgba(96, 217, 149, 0.28)',
    mint: CODE_GRAPH_PALETTE.mint,
    emerald: CODE_GRAPH_PALETTE.emerald,
  },
} as const);

export const KIND_COLORS = Object.freeze({
  entity: '#E5C78A',
  file: '#72B8A6',
  test: '#B8C98B',
  doc: '#E8BC6D',
  skill: '#F39B49',
  // Code languages share one green/teal family; Markdown keeps the established gold.
  python: '#5BD887', typescript: '#38C7A4', tsx: '#70DDB9', wiki: '#F1DB8C', config: '#79BEA1',
  js:'#88CE82', css: '#2FA89B', html: '#9ADCA4', json: '#67BF9D', markdown: '#E8BC6D', other:'#6FAF93',
} as const);

export const NODE_THEME_COLORS = Object.freeze({
  Entity: KIND_COLORS.entity,
  File: KIND_COLORS.file,
  Test: KIND_COLORS.test,
  Doc: KIND_COLORS.doc,
  Skill: KIND_COLORS.skill,
});

export const PRESENTATION_STORAGE = 'codeforest.presentation.v1';

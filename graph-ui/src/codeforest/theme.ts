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
  python: '#5BD887', typescript: '#F2A64A', tsx: '#FF8E52', wiki: '#F1DB8C', config: '#9DAAB3',
  js:'#F7D15B', css: '#B07CF6', html: '#F06BAE', json: '#C2A26B', markdown: '#E8BC6D', other:'#7EB997',
} as const);

export const NODE_THEME_COLORS = Object.freeze({
  Entity: KIND_COLORS.entity,
  File: KIND_COLORS.file,
  Test: KIND_COLORS.test,
  Doc: KIND_COLORS.doc,
  Skill: KIND_COLORS.skill,
});

export const PRESENTATION_STORAGE = 'codeforest.presentation.v1';

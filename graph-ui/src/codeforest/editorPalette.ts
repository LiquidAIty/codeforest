// Entity: Source Editing
// Relationship: Shares Monaco's syntax colors with the read-only CodeForest activity renderer.
/** Hex values without a leading #, as Monaco editor theme rules expect. */
export const MONACO_SYNTAX = {
  comment: '56806b',
  keyword: '8EE3BC',
  string: 'B8EDD5',
  type: '95D7D5',
  number: 'C5EAC4',
  variable: 'A6E6C1',
  delimiter: '71998B',
  operator: '8AB9A0',
} as const;

// Entity: Agent Integration
// Relationship: Retains the host graph renderer while CodeForest loads its own material painter.
export const previousEngraphis = (window as Window & {EngraphisGraph?:unknown}).EngraphisGraph;

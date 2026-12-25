import { Html } from "@react-three/drei";
import type { GraphNode } from "./types";
import { colorForLabel } from "./colors";

interface NodeTooltipProps {
  node: GraphNode;
}

export function NodeTooltip({ node }: NodeTooltipProps) {
  return (
    <Html
      position={[node.x, node.y + node.size * 0.7, node.z]}
      center
      style={{ pointerEvents: "none" }}
    >
      <div className="codegraph-galaxy-tooltip">
        <div className="codegraph-galaxy-tooltip-row">
          <span
            className="codegraph-galaxy-tooltip-dot"
            style={{ backgroundColor: colorForLabel(node.label) }}
          />
          <span className="codegraph-galaxy-tooltip-name">{node.name}</span>
          <span className="codegraph-galaxy-tooltip-kind">{node.label}</span>
        </div>
        {node.file_path && (
          <p className="codegraph-galaxy-tooltip-path">{node.file_path}</p>
        )}
      </div>
    </Html>
  );
}

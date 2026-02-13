import { createRequire } from "module";
import type { WdlGraph, GraphNode } from "../ir/types.js";

const require = createRequire(import.meta.url);
const dagre = require("dagre");

// ---------------------------------------------------------------------------
// Output types
// ---------------------------------------------------------------------------

export type LayoutNode = {
  id: string;
  kind: GraphNode["kind"];
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  parentId?: string;
  extra: {
    variable?: string;
    collection?: string;
    expression?: string;
    taskName?: string;
    alias?: string;
  };
};

export type LayoutEdge = {
  from: string;
  to: string;
  fromOutput: string;
  toInput: string;
  points: Array<{ x: number; y: number }>;
};

export type LayoutResult = {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
};

// ---------------------------------------------------------------------------
// Sizing constants per node kind
// ---------------------------------------------------------------------------

const NODE_SIZES: Record<GraphNode["kind"], { width: number; height: number }> =
  {
    call: { width: 220, height: 80 },
    scatter: { width: 280, height: 120 },
    conditional: { width: 260, height: 100 },
  };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Derive a human-readable label for a graph node.
 */
function labelFor(node: GraphNode): string {
  switch (node.kind) {
    case "call":
      return node.alias ?? node.taskName;
    case "scatter":
      return `scatter (${node.variable} in ${node.collection})`;
    case "conditional":
      return `if (${node.expression})`;
  }
}

/**
 * Build the `extra` bag carried through to rendering.
 */
function extraFor(node: GraphNode): LayoutNode["extra"] {
  switch (node.kind) {
    case "call":
      return { taskName: node.taskName, alias: node.alias };
    case "scatter":
      return { variable: node.variable, collection: node.collection };
    case "conditional":
      return { expression: node.expression };
  }
}

// ---------------------------------------------------------------------------
// Recursive node registration
// ---------------------------------------------------------------------------

/**
 * Walk the node tree and register every node (and parent relationships) on the
 * dagre graph.  Compound nodes (scatter / conditional) become dagre parents of
 * their children.
 */
function addNodes(
  g: InstanceType<typeof dagre.graphlib.Graph>,
  nodes: GraphNode[],
  parentId?: string,
): void {
  for (const node of nodes) {
    const size = NODE_SIZES[node.kind];

    g.setNode(node.id, {
      label: labelFor(node),
      width: size.width,
      height: size.height,
    });

    if (parentId !== undefined) {
      g.setParent(node.id, parentId);
    }

    // Recurse into compound nodes
    if (node.kind === "scatter" || node.kind === "conditional") {
      addNodes(g, node.children, node.id);
    }
  }
}

// ---------------------------------------------------------------------------
// Edge-source lookup map
// ---------------------------------------------------------------------------

/**
 * Build a map from `GraphEdge` serialised key (`from.nodeId + "|" + to.nodeId`)
 * to the original port names so we can attach them to `LayoutEdge` after dagre
 * has computed the spline points.
 */
type EdgeMeta = { fromOutput: string; toInput: string };

function buildEdgeMeta(graph: WdlGraph): Map<string, EdgeMeta> {
  const map = new Map<string, EdgeMeta>();
  for (const edge of graph.edges) {
    const key = `${edge.from.nodeId}|${edge.to.nodeId}`;
    map.set(key, { fromOutput: edge.from.output, toInput: edge.to.input });
  }
  return map;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Lay out a {@link WdlGraph} using the dagre hierarchical layout algorithm and
 * return pixel-positioned nodes and routed edges.
 *
 * @param graph     - The intermediate-representation graph produced by the
 *                    WDL parser stage.
 * @param direction - Layout direction: `"TB"` (top-to-bottom) or `"LR"`
 *                    (left-to-right).  Defaults to `"TB"`.
 * @returns A {@link LayoutResult} containing positioned nodes, routed edges,
 *          and the overall bounding-box dimensions.
 */
export function layoutGraph(
  graph: WdlGraph,
  direction: "TB" | "LR" = "TB",
): LayoutResult {
  // 1. Create a new dagre graph (compound mode enables parent/child grouping)
  const g = new dagre.graphlib.Graph({ compound: true });

  // 2. Graph-level options
  g.setGraph({
    rankdir: direction,
    ranksep: 80,
    nodesep: 60,
    marginx: 40,
    marginy: 40,
  });

  // 3. Default edge label
  g.setDefaultEdgeLabel(() => ({}));

  // 4. Register nodes recursively
  addNodes(g, graph.nodes);

  // 5. Register edges
  for (const edge of graph.edges) {
    g.setEdge(edge.from.nodeId, edge.to.nodeId);
  }

  // 6. Run the layout
  dagre.layout(g);

  // 7. Build a quick-lookup from node id -> GraphNode so we can tag kind/extra
  const nodeById = new Map<string, GraphNode>();
  (function collectNodes(nodes: GraphNode[]) {
    for (const n of nodes) {
      nodeById.set(n.id, n);
      if (n.kind === "scatter" || n.kind === "conditional") {
        collectNodes(n.children);
      }
    }
  })(graph.nodes);

  // 8. Build the parent map (id -> parentId) from the dagre graph
  const parentMap = new Map<string, string>();
  for (const nodeId of g.nodes() as string[]) {
    const parent = g.parent(nodeId) as string | undefined;
    if (parent !== undefined) {
      parentMap.set(nodeId, parent);
    }
  }

  // 9. Extract positioned nodes
  const layoutNodes: LayoutNode[] = [];

  for (const nodeId of g.nodes() as string[]) {
    const dagreNode = g.node(nodeId) as {
      x: number;
      y: number;
      width: number;
      height: number;
      label: string;
    };
    const irNode = nodeById.get(nodeId);

    // Safety: every node we registered should exist in both maps.
    if (!dagreNode || !irNode) continue;

    const ln: LayoutNode = {
      id: nodeId,
      kind: irNode.kind,
      label: dagreNode.label,
      x: dagreNode.x,
      y: dagreNode.y,
      width: dagreNode.width,
      height: dagreNode.height,
      extra: extraFor(irNode),
    };

    const parentId = parentMap.get(nodeId);
    if (parentId !== undefined) {
      ln.parentId = parentId;
    }

    layoutNodes.push(ln);
  }

  // 10. Extract positioned edges
  const edgeMeta = buildEdgeMeta(graph);
  const layoutEdges: LayoutEdge[] = [];

  for (const edgeObj of g.edges() as Array<{ v: string; w: string }>) {
    const dagreEdge = g.edge(edgeObj) as {
      points: Array<{ x: number; y: number }>;
    };

    const key = `${edgeObj.v}|${edgeObj.w}`;
    const meta = edgeMeta.get(key);

    layoutEdges.push({
      from: edgeObj.v,
      to: edgeObj.w,
      fromOutput: meta?.fromOutput ?? "",
      toInput: meta?.toInput ?? "",
      points: dagreEdge.points ?? [],
    });
  }

  // 11. Calculate total bounding box from node extents
  let maxX = 0;
  let maxY = 0;

  for (const n of layoutNodes) {
    const right = n.x + n.width / 2;
    const bottom = n.y + n.height / 2;
    if (right > maxX) maxX = right;
    if (bottom > maxY) maxY = bottom;
  }

  // Include the same margin used in the dagre graph options
  const margin = 40;

  return {
    nodes: layoutNodes,
    edges: layoutEdges,
    width: maxX + margin,
    height: maxY + margin,
  };
}

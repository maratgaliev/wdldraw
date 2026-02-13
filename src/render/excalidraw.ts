/**
 * Converts a dagre-based {@link LayoutResult} into an array of Excalidraw JSON
 * elements suitable for the Excalidraw MCP `create_view` tool.
 *
 * Nodes become rectangles (call/scatter) or diamonds (conditional), and edges
 * become arrow elements with start/end bindings so Excalidraw keeps them
 * attached when the diagram is manipulated interactively.
 *
 * @module render/excalidraw
 */

import type { LayoutResult, LayoutNode, LayoutEdge } from "../layout/layout.js";
import { STYLES } from "./styles.js";

// ---------------------------------------------------------------------------
// Shared defaults applied to every Excalidraw element
// ---------------------------------------------------------------------------

/** Base properties shared by all generated Excalidraw elements. */
interface ExcalidrawBaseElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: string;
  strokeWidth: number;
  strokeStyle: string;
  roughness: number;
  opacity: number;
  groupIds: string[];
  frameId: null;
  index: string;
  seed: number;
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  boundElements: null;
  updated: number;
  link: null;
  locked: boolean;
}

/**
 * Produce a deterministic seed from an element id so renderings are stable
 * across invocations.
 */
function seedFromId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) - hash + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/** Generate an Excalidraw-compatible z-index string for ordering. */
function indexForPosition(position: number): string {
  // Excalidraw uses fractional indices like "a0", "a1", etc.
  return `a${position}`;
}

/**
 * Build a base element object with shared defaults.  Callers override or
 * extend the returned object for specific element types.
 */
function baseElement(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  position: number,
): ExcalidrawBaseElement {
  return {
    id,
    type: "rectangle",
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: indexForPosition(position),
    seed: seedFromId(id),
    version: 1,
    versionNonce: seedFromId(id + "_nonce"),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
  };
}

// ---------------------------------------------------------------------------
// Node rendering
// ---------------------------------------------------------------------------

/** Style descriptor pulled from `STYLES` keyed by node kind. */
type NodeKind = LayoutNode["kind"];

function styleForKind(kind: NodeKind) {
  switch (kind) {
    case "call":
      return STYLES.call;
    case "scatter":
      return STYLES.scatter;
    case "conditional":
      return STYLES.conditional;
    default: {
      // Exhaustiveness guard -- fall back to call style.
      const _exhaustive: never = kind;
      void _exhaustive;
      return STYLES.call;
    }
  }
}

/**
 * Derive the display label for a layout node.
 *
 * - `call` nodes show the task name (and alias if present).
 * - `scatter` nodes show "scatter (variable)".
 * - `conditional` nodes show the condition expression.
 */
function labelForNode(node: LayoutNode): string {
  switch (node.kind) {
    case "call":
      return node.label;
    case "scatter":
      return node.label;
    case "conditional":
      return node.label;
  }
}

/**
 * Create the Excalidraw element(s) representing a single layout node.
 *
 * dagre supplies node coordinates as the **center** of the bounding box.
 * Excalidraw expects top-left origin, so we convert accordingly.
 */
function renderNode(node: LayoutNode, position: number): object[] {
  const topLeftX = node.x - node.width / 2;
  const topLeftY = node.y - node.height / 2;
  const style = styleForKind(node.kind);
  const label = labelForNode(node);

  const elements: object[] = [];

  if (node.kind === "conditional") {
    // Conditional nodes are rendered as diamonds.
    const elem = {
      ...baseElement(node.id, topLeftX, topLeftY, node.width, node.height, position),
      type: "diamond",
      strokeColor: style.strokeColor,
      backgroundColor: style.backgroundColor,
      fillStyle: "solid",
      roughness: 0,
      roundness: null,
    };
    elements.push(elem);
  } else if (node.kind === "scatter") {
    // Scatter nodes: dashed-stroke rectangle.
    const scatterStyle = STYLES.scatter;
    const elem = {
      ...baseElement(node.id, topLeftX, topLeftY, node.width, node.height, position),
      type: "rectangle",
      strokeColor: scatterStyle.strokeColor,
      backgroundColor: scatterStyle.backgroundColor,
      fillStyle: "solid",
      strokeStyle: scatterStyle.strokeStyle,
      roughness: 0,
      roundness: { type: 3 },
    };
    elements.push(elem);
  } else {
    // Call nodes: solid rounded rectangle.
    const elem = {
      ...baseElement(node.id, topLeftX, topLeftY, node.width, node.height, position),
      type: "rectangle",
      strokeColor: style.strokeColor,
      backgroundColor: style.backgroundColor,
      fillStyle: "solid",
      roughness: 0,
      roundness: { type: 3 },
    };
    elements.push(elem);
  }

  // Add a text label element centered inside the shape.
  const textId = `${node.id}_label`;
  const fontSize = style.fontSize;
  // Approximate text dimensions -- use 0.6 * fontSize per character width.
  const textWidth = Math.min(label.length * fontSize * 0.6, node.width - 16);
  const textHeight = fontSize * 1.4;
  const textX = topLeftX + (node.width - textWidth) / 2;
  const textY = topLeftY + (node.height - textHeight) / 2;

  const textElem = {
    ...baseElement(textId, textX, textY, textWidth, textHeight, position + 0.5),
    type: "text",
    text: label,
    fontSize,
    fontFamily: 1, // Virgil (hand-drawn) -- 1 is default Excalidraw font
    textAlign: "center",
    verticalAlign: "middle",
    strokeColor: style.strokeColor,
    backgroundColor: "transparent",
    containerId: node.id,
    originalText: label,
    autoResize: true,
    lineHeight: 1.25,
  };
  elements.push(textElem);

  return elements;
}

// ---------------------------------------------------------------------------
// Edge rendering
// ---------------------------------------------------------------------------

/**
 * Create the Excalidraw arrow element for a single layout edge.
 *
 * dagre provides an array of absolute waypoints (including source and target).
 * Excalidraw expects `points` relative to the arrow element's own `(x, y)`
 * which we set to the first waypoint.
 */
function renderEdge(edge: LayoutEdge, position: number): object[] {
  const edgeId = `edge_${edge.from}_${edge.to}`;
  const points = edge.points ?? [];

  // We need at least two points (source, target).  If dagre gave us none we
  // fall back to a straight line between (0,0) and a small offset.
  let relativePoints: [number, number][];
  let originX: number;
  let originY: number;

  if (points.length >= 2) {
    originX = points[0].x;
    originY = points[0].y;
    relativePoints = points.map((p) => [p.x - originX, p.y - originY] as [number, number]);
  } else {
    originX = 0;
    originY = 0;
    relativePoints = [
      [0, 0],
      [0, 60],
    ];
  }

  // Bounding box of the relative points (Excalidraw uses it for hit testing).
  const xs = relativePoints.map((p) => p[0]);
  const ys = relativePoints.map((p) => p[1]);
  const width = Math.max(Math.abs(Math.max(...xs) - Math.min(...xs)), 1);
  const height = Math.max(Math.abs(Math.max(...ys) - Math.min(...ys)), 1);

  const elements: object[] = [];

  const arrowElem = {
    ...baseElement(edgeId, originX, originY, width, height, position),
    type: "arrow",
    points: relativePoints,
    startBinding: {
      elementId: edge.from,
      focus: 0,
      gap: 5,
    },
    endBinding: {
      elementId: edge.to,
      focus: 0,
      gap: 5,
    },
    startArrowhead: null,
    endArrowhead: "arrow",
    strokeColor: STYLES.edge.strokeColor,
    backgroundColor: "transparent",
    fillStyle: "solid",
    roughness: 0,
    roundness: { type: 2 },
  };
  elements.push(arrowElem);

  // Use the output variable name as the edge label when available.
  const edgeLabel = edge.fromOutput || "";

  if (edgeLabel) {
    const midIndex = Math.floor(relativePoints.length / 2);
    const midPoint = relativePoints[midIndex];
    const labelId = `${edgeId}_label`;
    const fontSize = STYLES.edge.fontSize;
    const labelWidth = edgeLabel.length * fontSize * 0.6;
    const labelHeight = fontSize * 1.4;
    // Place the label slightly above the midpoint of the arrow path.
    const labelX = originX + midPoint[0] - labelWidth / 2;
    const labelY = originY + midPoint[1] - labelHeight - 4;

    const labelElem = {
      ...baseElement(labelId, labelX, labelY, labelWidth, labelHeight, position + 0.5),
      type: "text",
      text: edgeLabel,
      fontSize,
      fontFamily: 1,
      textAlign: "center",
      verticalAlign: "middle",
      strokeColor: STYLES.edge.strokeColor,
      backgroundColor: "transparent",
      containerId: null,
      originalText: edgeLabel,
      autoResize: true,
      lineHeight: 1.25,
    };
    elements.push(labelElem);
  }

  return elements;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Convert a fully laid-out graph into an array of Excalidraw JSON elements.
 *
 * The returned array can be passed directly to the Excalidraw MCP
 * `create_view` tool's `elements` parameter.
 *
 * @param layout - The dagre layout result containing positioned nodes and
 *   routed edges.
 * @returns An array of plain objects conforming to the Excalidraw element
 *   schema.
 */
export function toExcalidrawElements(layout: LayoutResult): object[] {
  const elements: object[] = [];
  let position = 0;

  // Render nodes first so they sit behind arrows in the z-order.
  for (const node of layout.nodes) {
    const nodeElements = renderNode(node, position);
    elements.push(...nodeElements);
    position += 1;
  }

  // Render edges on top.
  for (const edge of layout.edges) {
    const edgeElements = renderEdge(edge, position);
    elements.push(...edgeElements);
    position += 1;
  }

  return elements;
}

import type {
  WdlGraph,
  GraphNode,
  CallNode,
  ScatterNode,
  ConditionalNode,
  PortDecl,
  PortBinding,
  GraphEdge,
} from "./types.js";

/**
 * Minimal tree-sitter SyntaxNode interface for the NAN-based bindings.
 *
 * tree-sitter-wdl (NAN/0.20.x) exposes field accessors as dynamic
 * properties named `<field>Node` (e.g. `bodyNode`, `nameNode`).
 * We access them via bracket notation through the `field()` helper.
 */
type SyntaxNode = {
  type: string;
  text: string;
  namedChildren: SyntaxNode[];
  [key: string]: unknown;
};

/** Access a tree-sitter NAN field accessor (`<name>Node` property). */
function field(node: SyntaxNode, name: string): SyntaxNode | null {
  const value = node[`${name}Node`];
  return (value && typeof value === "object" && "type" in value)
    ? value as SyntaxNode
    : null;
}

// ---------------------------------------------------------------------------
// ID generator
// ---------------------------------------------------------------------------

function createIdGenerator(): (base: string) => string {
  const seen = new Map<string, number>();
  return (base: string): string => {
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count}`;
  };
}

// ---------------------------------------------------------------------------
// CST helpers
// ---------------------------------------------------------------------------

function findChild(parent: SyntaxNode, nodeType: string): SyntaxNode | null {
  return parent.namedChildren.find((c) => c.type === nodeType) ?? null;
}

function filterChildren(parent: SyntaxNode, nodeType: string): SyntaxNode[] {
  return parent.namedChildren.filter((c) => c.type === nodeType);
}

// ---------------------------------------------------------------------------
// Declaration extraction
// ---------------------------------------------------------------------------

function parseDeclaration(node: SyntaxNode): PortDecl {
  const typeNode = field(node, "type");
  const nameNode = field(node, "name");
  return {
    name: nameNode?.text ?? "",
    type: typeNode?.text ?? "",
  };
}

function extractInputs(workflowBody: SyntaxNode): PortDecl[] {
  const inputSection = findChild(workflowBody, "input");
  if (!inputSection) return [];

  const declarations = field(inputSection, "declarations");
  if (!declarations) return [];

  return declarations.namedChildren
    .filter(
      (c) => c.type === "unbound_declaration" || c.type === "bound_declaration",
    )
    .map(parseDeclaration);
}

function extractOutputs(workflowBody: SyntaxNode): PortDecl[] {
  const outputSection = findChild(workflowBody, "output");
  if (!outputSection) return [];

  const declarations = field(outputSection, "declarations");
  if (!declarations) return [];

  return declarations.namedChildren
    .filter((c) => c.type === "bound_declaration")
    .map(parseDeclaration);
}

// ---------------------------------------------------------------------------
// Expression scanning — find field_expression nodes
// ---------------------------------------------------------------------------

function collectFieldExpressions(node: SyntaxNode): SyntaxNode[] {
  const results: SyntaxNode[] = [];

  function walk(n: SyntaxNode): void {
    if (n.type === "field_expression") {
      results.push(n);
    }
    for (const child of n.namedChildren) {
      walk(child);
    }
  }

  walk(node);
  return results;
}

// ---------------------------------------------------------------------------
// Call node extraction
// ---------------------------------------------------------------------------

function buildCallNode(
  node: SyntaxNode,
  nextId: (base: string) => string,
): CallNode {
  const targetNode = field(node, "target");
  const taskName = targetNode?.text ?? "";

  const aliasNode = field(node, "alias");
  const aliasNameNode = aliasNode ? field(aliasNode, "name") : null;
  const alias = aliasNameNode?.text;

  const baseName = alias ?? taskName.split(".").pop() ?? taskName;
  const id = nextId(baseName);

  const inputs: PortBinding[] = [];
  const callInputsNode = field(node, "inputs");
  if (callInputsNode) {
    const callInputNodes = filterChildren(callInputsNode, "call_input");
    for (const ci of callInputNodes) {
      const inputNameNode = field(ci, "name");
      const exprNode = field(ci, "expression");
      const binding: PortBinding = {
        inputName: inputNameNode?.text ?? "",
        expression: exprNode?.text ?? "",
      };

      if (exprNode) {
        const fieldExprs = collectFieldExpressions(exprNode);
        if (fieldExprs.length > 0) {
          const fe = fieldExprs[0];
          const objNode = field(fe, "object");
          const fieldNameNode = field(fe, "name");
          if (objNode && fieldNameNode) {
            binding.sourceRef = {
              nodeId: objNode.text,
              output: fieldNameNode.text,
            };
          }
        }
      }

      inputs.push(binding);
    }
  }

  return {
    kind: "call",
    id,
    taskName,
    ...(alias !== undefined ? { alias } : {}),
    inputs,
  };
}

// ---------------------------------------------------------------------------
// Scatter / Conditional node extraction
// ---------------------------------------------------------------------------

function buildScatterNode(
  node: SyntaxNode,
  nextId: (base: string) => string,
): ScatterNode {
  const variableNode = field(node, "name");
  const collectionNode = field(node, "expression");
  const bodyNode = field(node, "body");

  const variable = variableNode?.text ?? "";
  const id = nextId(`scatter_${variable}`);

  return {
    kind: "scatter",
    id,
    variable,
    collection: collectionNode?.text ?? "",
    children: bodyNode ? walkBody(bodyNode, nextId) : [],
  };
}

function buildConditionalNode(
  node: SyntaxNode,
  nextId: (base: string) => string,
): ConditionalNode {
  const exprNode = field(node, "expression");
  const bodyNode = field(node, "body");

  const id = nextId("conditional");

  return {
    kind: "conditional",
    id,
    expression: exprNode?.text ?? "",
    children: bodyNode ? walkBody(bodyNode, nextId) : [],
  };
}

// ---------------------------------------------------------------------------
// Body walker
// ---------------------------------------------------------------------------

function walkBody(
  bodyNode: SyntaxNode,
  nextId: (base: string) => string,
): GraphNode[] {
  const nodes: GraphNode[] = [];

  for (const child of bodyNode.namedChildren) {
    switch (child.type) {
      case "call":
        nodes.push(buildCallNode(child, nextId));
        break;
      case "scatter":
        nodes.push(buildScatterNode(child, nextId));
        break;
      case "conditional":
        nodes.push(buildConditionalNode(child, nextId));
        break;
    }
  }

  return nodes;
}

// ---------------------------------------------------------------------------
// Flatten graph nodes for edge resolution
// ---------------------------------------------------------------------------

function flattenCallNodes(nodes: GraphNode[]): CallNode[] {
  const result: CallNode[] = [];

  function walk(list: GraphNode[]): void {
    for (const node of list) {
      if (node.kind === "call") {
        result.push(node);
      } else {
        walk(node.children);
      }
    }
  }

  walk(nodes);
  return result;
}

// ---------------------------------------------------------------------------
// Edge resolution
// ---------------------------------------------------------------------------

function resolveEdges(nodes: GraphNode[]): GraphEdge[] {
  const allCalls = flattenCallNodes(nodes);
  const knownIds = new Set<string>(allCalls.map((c) => c.id));
  const edges: GraphEdge[] = [];

  for (const call of allCalls) {
    for (const binding of call.inputs) {
      if (!binding.sourceRef) continue;

      const { nodeId: rawSourceId, output } = binding.sourceRef;
      const sourceId = knownIds.has(rawSourceId) ? rawSourceId : null;

      if (sourceId !== null) {
        edges.push({
          from: { nodeId: sourceId, output },
          to: { nodeId: call.id, input: binding.inputName },
        });
      }
    }
  }

  return edges;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function buildGraph(tree: { rootNode: unknown }): WdlGraph {
  const root = tree.rootNode as SyntaxNode;

  // Find document_body (contains top-level workflow/task definitions)
  const documentBody = findChild(root, "document_body") ?? root;

  let workflowNode: SyntaxNode | null = findChild(documentBody, "workflow");
  if (!workflowNode) {
    workflowNode = findChild(root, "workflow");
  }

  if (!workflowNode) {
    throw new Error("buildGraph: no workflow node found in the document CST");
  }

  const nameNode = field(workflowNode, "name");
  const workflowName = nameNode?.text ?? "";

  const bodyNode = field(workflowNode, "body");
  if (!bodyNode) {
    return { workflowName, inputs: [], outputs: [], nodes: [], edges: [] };
  }

  const inputs = extractInputs(bodyNode);
  const outputs = extractOutputs(bodyNode);

  const nextId = createIdGenerator();
  const nodes = walkBody(bodyNode, nextId);
  const edges = resolveEdges(nodes);

  return { workflowName, inputs, outputs, nodes, edges };
}

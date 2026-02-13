export type PortDecl = {
  name: string;
  type: string; // WDL type as string, e.g. "File", "String", "Array[File]"
};

export type PortBinding = {
  inputName: string;
  expression: string; // raw expression text, e.g. "task_a.output_file"
  sourceRef?: { nodeId: string; output: string }; // resolved reference if it's a field_expression
};

export type CallNode = {
  kind: "call";
  id: string;
  taskName: string;
  alias?: string;
  inputs: PortBinding[];
};

export type ScatterNode = {
  kind: "scatter";
  id: string;
  variable: string;
  collection: string; // expression text for the collection being scattered over
  children: GraphNode[];
};

export type ConditionalNode = {
  kind: "conditional";
  id: string;
  expression: string; // the condition expression text
  children: GraphNode[];
};

export type GraphNode = CallNode | ScatterNode | ConditionalNode;

export type GraphEdge = {
  from: { nodeId: string; output: string };
  to: { nodeId: string; input: string };
};

export type WdlGraph = {
  workflowName: string;
  inputs: PortDecl[];
  outputs: PortDecl[];
  nodes: GraphNode[];
  edges: GraphEdge[];
};

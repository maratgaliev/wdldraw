/**
 * Quick end-to-end smoke test: parse the scatter-gather fixture, build the
 * graph, lay it out, and render Excalidraw elements.  Prints the resulting
 * JSON to stdout so we can visually inspect the output.
 */

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { parseWdl } from "../src/parser/parse.js";
import { buildGraph } from "../src/ir/build-graph.js";
import { layoutGraph } from "../src/layout/layout.js";
import { toExcalidrawElements } from "../src/render/excalidraw.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(__dirname, "fixtures/scatter-gather.wdl");
const source = readFileSync(fixturePath, "utf-8");

console.log("--- Parsing WDL ---");
const tree = parseWdl(source);
console.log("Root node type:", tree.rootNode.type);

console.log("\n--- Building graph ---");
const graph = buildGraph(tree);
console.log("Workflow:", graph.workflowName);
console.log("Inputs:", graph.inputs.map((i) => `${i.type} ${i.name}`));
console.log("Outputs:", graph.outputs.map((o) => `${o.type} ${o.name}`));
console.log(
  "Nodes:",
  graph.nodes.map((n) => `${n.kind}:${n.id}`),
);
console.log(
  "Edges:",
  graph.edges.map((e) => `${e.from.nodeId}.${e.from.output} -> ${e.to.nodeId}.${e.to.input}`),
);

console.log("\n--- Layout ---");
const layout = layoutGraph(graph, "TB");
console.log(`Canvas: ${layout.width} x ${layout.height}`);
for (const node of layout.nodes) {
  console.log(
    `  [${node.kind}] ${node.id} at (${Math.round(node.x)}, ${Math.round(node.y)}) ${node.width}x${node.height} label="${node.label}"`,
  );
}
for (const edge of layout.edges) {
  console.log(
    `  ${edge.from} --${edge.fromOutput}--> ${edge.to} (${edge.points.length} waypoints)`,
  );
}

console.log("\n--- Excalidraw elements ---");
const elements = toExcalidrawElements(layout);
console.log(`Generated ${elements.length} elements`);
console.log("\nJSON output (first 2000 chars):");
const json = JSON.stringify(elements, null, 2);
console.log(json.slice(0, 2000));
if (json.length > 2000) {
  console.log(`... (${json.length} total chars)`);
}

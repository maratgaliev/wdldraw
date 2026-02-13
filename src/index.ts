#!/usr/bin/env node

import { readFile } from "fs/promises";
import { resolve } from "path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { parseWdl } from "./parser/parse.js";
import { buildGraph } from "./ir/build-graph.js";
import { layoutGraph } from "./layout/layout.js";
import { toExcalidrawElements } from "./render/excalidraw.js";

const server = new McpServer({
  name: "wdldraw",
  version: "0.1.0",
});

server.tool(
  "render_wdl",
  "Parse a WDL file and return Excalidraw elements representing its execution flow. Pass the returned JSON to Excalidraw MCP create_view to render the diagram.",
  {
    file_path: z.string().describe("Absolute path to a .wdl file"),
    direction: z
      .enum(["TB", "LR"])
      .default("TB")
      .describe("Layout direction: TB (top-to-bottom) or LR (left-to-right)"),
  },
  async ({ file_path, direction }) => {
    const absPath = resolve(file_path);
    const source = await readFile(absPath, "utf-8");

    const tree = parseWdl(source);
    const graph = buildGraph(tree);
    const layout = layoutGraph(graph, direction);
    const elements = toExcalidrawElements(layout);

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(elements),
        },
      ],
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);

# wdldraw

Render [WDL](https://github.com/openwdl/wdl) (Workflow Description Language) pipeline execution flows as interactive [Excalidraw](https://excalidraw.com) diagrams.

Built as an [MCP](https://modelcontextprotocol.io) server — point any AI agent at a `.wdl` file and get a hand-drawn-style diagram of the pipeline.

![concept](https://img.shields.io/badge/status-prototype-orange)

### Generated diagram

![Excalidraw diagram of a WDL variant-calling pipeline](screens/chart.png)

### MCP integration in Cursor

![wdldraw and Excalidraw MCP servers in Cursor](screens/mcp.png)

## How it works

```
WDL File → tree-sitter parser → DAG (IR) → dagre layout → Excalidraw JSON
```

| Layer | What it does | Tech |
|---|---|---|
| **Parser** | Parses WDL source into a concrete syntax tree | [tree-sitter-wdl](https://github.com/jdidion/tree-sitter-wdl) |
| **IR** | Extracts workflow graph: calls, scatter, conditionals, data-flow edges | Custom TypeScript |
| **Layout** | Positions nodes using hierarchical DAG layout with compound grouping | [dagre](https://github.com/dagrejs/dagre) |
| **Renderer** | Converts positioned graph to Excalidraw element JSON | Custom TypeScript |
| **Server** | Exposes `render_wdl` tool via MCP stdio transport | [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) |

### Visual mapping

| WDL construct | Excalidraw shape | Color |
|---|---|---|
| Task call | Rounded rectangle | Blue |
| Scatter block | Dashed rectangle (contains children) | Purple |
| Conditional (if) | Diamond | Yellow |
| Data-flow edge | Arrow with output label | Gray |

## Quick start

```bash
npm install
```

### Use as MCP server

Add to your `.mcp.json` (Claude Code) or MCP config:

```json
{
  "mcpServers": {
    "wdldraw": {
      "command": "npx",
      "args": ["tsx", "/path/to/wdldraw/src/index.ts"]
    }
  }
}
```

Then ask your AI agent:

> Use render_wdl on my-pipeline.wdl, then pass the result to Excalidraw's create_view.

The `render_wdl` tool accepts:

| Parameter | Type | Default | Description |
|---|---|---|---|
| `file_path` | string | required | Absolute path to a `.wdl` file |
| `direction` | `"TB"` \| `"LR"` | `"TB"` | Layout direction (top-to-bottom or left-to-right) |

It returns Excalidraw JSON elements — pair it with the [Excalidraw MCP](https://github.com/excalidraw/excalidraw-mcp) server's `create_view` tool for rendering.

### Run standalone

```bash
npx tsx test/e2e.ts
```

This parses the included `test/fixtures/scatter-gather.wdl` fixture and prints the graph structure and Excalidraw JSON to stdout.

## Project structure

```
src/
├── index.ts              # MCP server entry point
├── parser/
│   └── parse.ts          # tree-sitter-wdl wrapper
├── ir/
│   ├── types.ts          # WdlGraph, GraphNode, GraphEdge
│   └── build-graph.ts    # CST → WdlGraph with edge resolution
├── layout/
│   └── layout.ts         # dagre layout with compound nodes
└── render/
    ├── excalidraw.ts     # LayoutResult → Excalidraw elements
    └── styles.ts         # Color palette
```

## Supported WDL constructs

- `workflow` with `input` / `output` blocks
- `call` statements (with aliases via `as`)
- `scatter` blocks (parallel execution)
- `if` conditionals
- Data-flow edges resolved from `task.output` references in call inputs
- Qualified identifiers for imported task references

Targets WDL 1.x (via tree-sitter-wdl grammar).

## Requirements

- Node.js 18+
- npm

## License

MIT

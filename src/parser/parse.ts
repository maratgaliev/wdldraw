import { createRequire } from "module";

const require = createRequire(import.meta.url);
const Parser = require("tree-sitter") as typeof import("tree-sitter");
const WDL = require("tree-sitter-wdl");

/** Convenience alias for tree-sitter syntax nodes. */
export type SyntaxNode = import("tree-sitter").SyntaxNode;

/**
 * Parse a WDL source string into a tree-sitter concrete syntax tree.
 *
 * @param source - WDL source code as a string.
 * @returns The parsed tree-sitter Tree.
 */
export function parseWdl(source: string): import("tree-sitter").Tree {
  const parser = new Parser();
  parser.setLanguage(WDL);
  return parser.parse(source);
}

export { Parser };

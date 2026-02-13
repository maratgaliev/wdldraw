/**
 * Visual style constants for Excalidraw rendering of WDL graph nodes and edges.
 *
 * Each node kind maps to a distinct color palette so that call, scatter,
 * conditional, input, and output elements are immediately distinguishable in
 * the resulting diagram.
 */
export const STYLES = {
  call: {
    backgroundColor: "#a5d8ff", // light blue
    strokeColor: "#1971c2",
    fontSize: 16,
  },
  scatter: {
    backgroundColor: "#e5dbff", // light purple
    strokeColor: "#7048e8",
    strokeStyle: "dashed" as const,
    fontSize: 14,
  },
  conditional: {
    backgroundColor: "#fff3bf", // light yellow
    strokeColor: "#e67700",
    fontSize: 14,
  },
  edge: {
    strokeColor: "#495057",
    fontSize: 12,
  },
  input: {
    backgroundColor: "#b2f2bb", // light green
    strokeColor: "#2f9e44",
    fontSize: 14,
  },
  output: {
    backgroundColor: "#ffc9c9", // light red
    strokeColor: "#e03131",
    fontSize: 14,
  },
} as const;

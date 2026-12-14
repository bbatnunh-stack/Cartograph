import dagre, { type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre";
import type { GroupView, MapView } from "../../graph/view.ts";

// Sizes are computed, not measured: dagre needs them before anything renders,
// and the nodes are drawn at exactly these sizes so the two never disagree.

/** Geist Mono at 11px advances 0.6em per character. */
export const CHAR_WIDTH = 6.6;
const PAD_X = 10;
/** 1px border each side, plus a little room so glyph rounding never truncates a label. */
const FRAME = 2 + 4;

export const FOLDED_MIN_HEIGHT = 34;
/** Extra height the most depended-on box gets; the rest scale by square root. */
const FOLDED_EXTRA_HEIGHT = 42;

export const PANEL_HEADER_HEIGHT = 22;
export const ROW_HEIGHT = 18;
const PANEL_MIN_WIDTH = 200;
const PANEL_MAX_WIDTH = 420;
/** Space a row keeps for its swatch and its in/out counts. */
const ROW_CHROME = 14 + 9 * CHAR_WIDTH;

export type Rect = { x: number; y: number; width: number; height: number };

export type Layout = {
  rects: ReadonlyMap<string, Rect>;
  bounds: Rect;
};

export function panelHeaderText(group: GroupView): string {
  return `${group.label}  ${group.fileCount} files  in ${group.fanIn} out ${group.fanOut}`;
}

function sizeOf(group: GroupView, maxFanIn: number): { width: number; height: number } {
  if (!group.open) {
    // Width follows the label alone, so a long name never reads as an important box.
    const width = Math.ceil(Math.max(group.label.length, 8) * CHAR_WIDTH + 2 * PAD_X + FRAME);
    const height = Math.round(FOLDED_MIN_HEIGHT + FOLDED_EXTRA_HEIGHT * Math.sqrt(group.fanIn / maxFanIn));
    return { width, height };
  }
  const longestRow = Math.max(0, ...group.rows.map((row) => row.label.length));
  const content = Math.max(panelHeaderText(group).length * CHAR_WIDTH, longestRow * CHAR_WIDTH + ROW_CHROME);
  const width = Math.ceil(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, content + 2 * PAD_X + FRAME)));
  const lines = group.rows.length + (group.hiddenRows > 0 ? 1 : 0);
  // +2 for the panel's border.
  return { width, height: PANEL_HEADER_HEIGHT + lines * ROW_HEIGHT + 2 };
}

/** Same view in, same picture out: nodes and edges enter dagre in a fixed order. */
export function layoutView(view: MapView): Layout {
  const graph = new dagre.graphlib.Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: false });
  graph.setGraph({ rankdir: "LR", nodesep: 14, ranksep: 64, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));

  const maxFanIn = Math.max(1, ...view.groups.map((group) => group.fanIn));
  for (const group of view.groups) graph.setNode(group.id, sizeOf(group, maxFanIn));
  for (const edge of view.edges) {
    // A line inside one panel says nothing about where the panel sits.
    if (edge.inner) continue;
    if (!graph.hasEdge(edge.source.group, edge.target.group)) graph.setEdge(edge.source.group, edge.target.group);
  }

  dagre.layout(graph);

  const rects = new Map<string, Rect>();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const group of view.groups) {
    const node = graph.node(group.id);
    // dagre places centres; the canvas places top-left corners.
    const rect = { x: (node.x ?? 0) - node.width / 2, y: (node.y ?? 0) - node.height / 2, width: node.width, height: node.height };
    rects.set(group.id, rect);
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  const bounds = rects.size ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : { x: 0, y: 0, width: 0, height: 0 };
  return { rects, bounds };
}

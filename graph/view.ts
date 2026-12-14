import type { Edge, FileNode, RepoPath } from "../parser/types.ts";
import type { Folding } from "./fold.ts";
import { shortestUniqueLabels } from "./labels.ts";

// What the map shows for a given folding and set of open folders: which boxes,
// which rows, and which lines between them. Pure — the canvas only draws this.

/** Rows an open panel shows before it says how many more there are. */
export const MAX_ROWS = 12;

/** Where a line ends: a folded box, a row in an open panel, or a panel's "more" line. */
export type Anchor = { group: RepoPath; handle: string };
export const NODE_HANDLE = "node";
export const MORE_HANDLE = "more";
export const rowHandle = (path: RepoPath) => `row:${path}`;
export const anchorKey = (anchor: Anchor) => `${anchor.group}\u0000${anchor.handle}`;

export type RowView = {
  path: RepoPath;
  /** Path inside the panel's folder, shortened to what's unique within the panel. */
  label: string;
  extension: string;
  role: string | null;
  fanIn: number;
  fanOut: number;
};

export type GroupView = {
  id: RepoPath;
  label: string;
  fileCount: number;
  /** Distinct files outside this folder that import something in it. */
  fanIn: number;
  /** Distinct files outside this folder that something in it imports. */
  fanOut: number;
  open: boolean;
  /** Empty when folded. */
  rows: RowView[];
  /** Files in an open panel that didn't get a row. */
  hiddenRows: number;
};

export type EdgeView = {
  id: string;
  source: Anchor;
  target: Anchor;
  /** File-to-file edges drawn as this one line. */
  fileEdges: number;
  /** Both ends are rows of the same open panel. */
  inner: boolean;
};

export type MapView = {
  groups: GroupView[];
  edges: EdgeView[];
  anchorOf: ReadonlyMap<RepoPath, Anchor>;
};

/** The parser can list an import and a re-export between the same two files; a line is one pair. */
export function distinctPairs(edges: readonly Edge[]): { source: RepoPath; target: RepoPath }[] {
  const seen = new Set<string>();
  const pairs: { source: RepoPath; target: RepoPath }[] = [];
  for (const { source, target } of edges) {
    const key = `${source}\u0000${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({ source, target });
  }
  return pairs;
}

function relativeTo(folder: RepoPath, path: RepoPath): string {
  return folder === "." ? path : path.slice(folder.length + 1);
}

export function buildView(
  files: readonly FileNode[],
  edges: readonly Edge[],
  folding: Folding,
  open: ReadonlySet<RepoPath>,
): MapView {
  const fileByPath = new Map(files.map((file) => [file.path, file]));
  const pairs = distinctPairs(edges);

  // Every box is on screen at once, folded or open, so labels are unique across all of them.
  const groupLabels = shortestUniqueLabels(folding.groups.map((group) => group.id));

  const anchorOf = new Map<RepoPath, Anchor>();
  const groups: GroupView[] = folding.groups.map((group) => {
    const importers = new Set<RepoPath>();
    const imported = new Set<RepoPath>();
    for (const { source, target } of pairs) {
      const sourceGroup = folding.groupOf.get(source);
      const targetGroup = folding.groupOf.get(target);
      if (targetGroup === group.id && sourceGroup !== group.id) importers.add(source);
      if (sourceGroup === group.id && targetGroup !== group.id) imported.add(target);
    }

    const isOpen = open.has(group.id);
    const shown = isOpen ? group.files.slice(0, MAX_ROWS) : [];
    // Unique among the rows on screen; files behind "more" aren't shown, so they don't lengthen anything.
    const rowLabels = shortestUniqueLabels(shown.map((path) => relativeTo(group.id, path)));
    const rows: RowView[] = shown.map((path) => {
      const file = fileByPath.get(path);
      return {
        path,
        label: rowLabels.get(relativeTo(group.id, path)) ?? path,
        extension: file?.extension ?? "",
        role: file?.role ?? null,
        fanIn: file?.fanIn ?? 0,
        fanOut: file?.fanOut ?? 0,
      };
    });

    for (const path of group.files) {
      const handle = !isOpen ? NODE_HANDLE : shown.includes(path) ? rowHandle(path) : MORE_HANDLE;
      anchorOf.set(path, { group: group.id, handle });
    }

    return {
      id: group.id,
      label: group.id === "." ? "(root)" : (groupLabels.get(group.id) ?? group.id),
      fileCount: group.files.length,
      fanIn: importers.size,
      fanOut: imported.size,
      open: isOpen,
      rows,
      hiddenRows: group.files.length - shown.length,
    };
  });

  // Inside an open panel, rows connect to each other too. Only an edge whose two
  // ends share one anchor — both in a folded box, or both behind "more" — has
  // nothing distinct to draw between; selection still reaches it through the file edges.
  const lines = new Map<string, EdgeView>();
  for (const { source, target } of pairs) {
    const from = anchorOf.get(source);
    const to = anchorOf.get(target);
    if (!from || !to || anchorKey(from) === anchorKey(to)) continue;
    const id = `${anchorKey(from)}\u0001${anchorKey(to)}`;
    const line = lines.get(id);
    if (line) line.fileEdges++;
    else lines.set(id, { id, source: from, target: to, fileEdges: 1, inner: from.group === to.group });
  }

  return {
    groups,
    edges: [...lines.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    anchorOf,
  };
}

export type Selection = { kind: "group"; id: RepoPath } | { kind: "file"; path: RepoPath };

export type Highlight = {
  /** Anchors kept at full strength. */
  anchors: ReadonlySet<string>;
  /** Lines kept at full strength, and which way they run relative to the selection. */
  edges: ReadonlyMap<string, "in" | "out" | "inside">;
};

/** The selection, its edges, and whatever those edges reach. Everything else dims. */
export function highlight(
  view: MapView,
  edges: readonly Edge[],
  folding: Folding,
  selection: Selection,
): Highlight {
  const selected = new Set(
    selection.kind === "file"
      ? [selection.path]
      : (folding.groups.find((group) => group.id === selection.id)?.files ?? []),
  );

  const anchors = new Set<string>();
  const lines = new Map<string, "in" | "out" | "inside">();
  const keep = (path: RepoPath) => {
    const anchor = view.anchorOf.get(path);
    if (anchor) anchors.add(anchorKey(anchor));
  };
  for (const path of selected) keep(path);

  for (const { source, target } of distinctPairs(edges)) {
    const out = selected.has(source);
    const into = selected.has(target);
    if (!out && !into) continue;
    keep(source);
    keep(target);
    const from = view.anchorOf.get(source);
    const to = view.anchorOf.get(target);
    if (!from || !to) continue;
    const id = `${anchorKey(from)}\u0001${anchorKey(to)}`;
    // An edge between two selected files is inside the selection: kept, but not a
    // direction out of it. A line that also carries a crossing edge shows the direction.
    if (out && !into) lines.set(id, "out");
    else if (into && !out) lines.set(id, "in");
    else if (!lines.has(id)) lines.set(id, "inside");
  }
  return { anchors, edges: lines };
}

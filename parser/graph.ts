import type { Edge, EdgeKind, ImportRecord, RepoPath } from "./types.ts";

// Pure functions over the import records and edge list: no IO, nothing to mock.

/**
 * One edge per (source, target, kind). Importing a file twice (a type import
 * and a value import, say) is one connection, not two.
 */
export function edgesFromImports(imports: readonly ImportRecord[]): Edge[] {
  const seen = new Set<string>();
  const edges: Edge[] = [];
  for (const record of imports) {
    if (record.outcome.status !== "internal" || record.kind === "require") continue;
    const kind: EdgeKind = record.kind;
    const edge = { source: record.from, target: record.outcome.target, kind };
    const key = `${edge.source}\0${edge.target}\0${edge.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push(edge);
  }
  return edges;
}

/**
 * Fan-in and fan-out count distinct files, so a file both imported and
 * re-exported from the same place counts once.
 */
export function fanCounts(
  paths: readonly RepoPath[],
  edges: readonly Edge[],
): Map<RepoPath, { fanIn: number; fanOut: number }> {
  const pairs = new Set<string>();
  const counts = new Map(paths.map((path) => [path, { fanIn: 0, fanOut: 0 }]));
  for (const edge of edges) {
    const key = `${edge.source}\0${edge.target}`;
    if (pairs.has(key)) continue;
    pairs.add(key);
    const source = counts.get(edge.source);
    const target = counts.get(edge.target);
    if (source) source.fanOut += 1;
    if (target) target.fanIn += 1;
  }
  return counts;
}

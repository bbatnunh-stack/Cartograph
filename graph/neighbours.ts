import type { Edge, FileNode, RepoPath } from "../parser/types.ts";
import { distinctPairs } from "./view.ts";

// Who imports whom, read straight off the edge list. The detail pane's counts
// are the lengths of these lists, so a count and the rows under it can't disagree.

export type Neighbours = {
  /** Files this one imports, sorted. */
  dependsOn: ReadonlyMap<RepoPath, readonly RepoPath[]>;
  /** Files that import this one, sorted. */
  dependents: ReadonlyMap<RepoPath, readonly RepoPath[]>;
};

const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function neighboursOf(files: readonly FileNode[], edges: readonly Edge[]): Neighbours {
  const dependsOn = new Map<RepoPath, RepoPath[]>(files.map((file) => [file.path, []]));
  const dependents = new Map<RepoPath, RepoPath[]>(files.map((file) => [file.path, []]));
  for (const { source, target } of distinctPairs(edges)) {
    dependsOn.get(source)?.push(target);
    dependents.get(target)?.push(source);
  }
  for (const list of dependsOn.values()) list.sort(byPath);
  for (const list of dependents.values()) list.sort(byPath);
  return { dependsOn, dependents };
}

export type Ranked = { path: RepoPath; count: number };

export type RepositorySummary = {
  /** Every file something imports, most importers first. */
  mostDependedOn: Ranked[];
  /**
   * Every file nothing imports, ranked by how much it imports: the more a file
   * pulls in, the more of the repository reading it opens up.
   */
  importedByNothing: Ranked[];
  /** Files the adapter's conventions gave no role. */
  unidentified: number;
};

export function summarise(files: readonly FileNode[], neighbours: Neighbours): RepositorySummary {
  const ranked = (list: Ranked[]) => list.sort((a, b) => b.count - a.count || byPath(a.path, b.path));
  const mostDependedOn: Ranked[] = [];
  const importedByNothing: Ranked[] = [];
  for (const file of files) {
    const importers = neighbours.dependents.get(file.path)?.length ?? 0;
    if (importers > 0) mostDependedOn.push({ path: file.path, count: importers });
    else importedByNothing.push({ path: file.path, count: neighbours.dependsOn.get(file.path)?.length ?? 0 });
  }
  return {
    mostDependedOn: ranked(mostDependedOn),
    importedByNothing: ranked(importedByNothing),
    unidentified: files.filter((file) => file.role === null).length,
  };
}

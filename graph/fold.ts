import type { FileNode, RepoPath } from "../parser/types.ts";

// Folding decides which boxes the map starts with. Nothing here is tuned to a
// particular repository: the threshold is solved for, and the repository's own
// shape decides how deep the boxes go.

/** "Under roughly two dozen" — the most boxes someone can read at once. */
export const MAX_GROUPS = 24;

/** "Fewer than a couple of files": the first pass only folds single-file directories. */
const FIRST_THRESHOLD = 2;

export type Group = {
  /** The directory this box stands for, "." for the root. */
  id: RepoPath;
  /** Every file inside it, own and folded in, sorted. */
  files: RepoPath[];
};

export type Folding = {
  /** Directories holding fewer files than this were folded into their parent. */
  threshold: number;
  /** Sorted by id. */
  groups: Group[];
  /** File path to the id of the group that holds it. */
  groupOf: ReadonlyMap<RepoPath, RepoPath>;
};

export function parentDirectory(directory: RepoPath): RepoPath | null {
  if (directory === ".") return null;
  const slash = directory.lastIndexOf("/");
  return slash === -1 ? "." : directory.slice(0, slash);
}

function depthOf(directory: RepoPath): number {
  return directory === "." ? 0 : directory.split("/").length;
}

/**
 * One fold at a fixed threshold. Every directory starts as its own node; then,
 * deepest level first, every directory holding fewer than `threshold` files
 * merges into its parent.
 */
export function foldAt(files: readonly FileNode[], threshold: number): Map<RepoPath, RepoPath[]> {
  const holdings = new Map<RepoPath, RepoPath[]>();
  for (const file of files) {
    // Ancestors are created too, so a directory with only subdirectories
    // still exists to receive what folds up into it.
    for (let directory: RepoPath | null = file.folder; directory !== null; directory = parentDirectory(directory)) {
      if (!holdings.has(directory)) holdings.set(directory, []);
    }
    holdings.get(file.folder)?.push(file.path);
  }

  const maxDepth = Math.max(0, ...[...holdings.keys()].map(depthOf));
  for (let depth = maxDepth; depth > 0; depth--) {
    // Decide every merge at this depth before applying any of them. Merges go
    // to the level above, so nothing decided here can change another decision
    // at the same depth — each pass sees the counts as the deeper passes left them.
    const merging = [...holdings.entries()]
      .filter(([directory, held]) => depthOf(directory) === depth && held.length < threshold)
      .map(([directory]) => directory)
      .sort();
    for (const directory of merging) {
      const parent = parentDirectory(directory);
      const held = holdings.get(directory);
      if (parent === null || held === undefined) continue;
      holdings.get(parent)?.push(...held);
      holdings.delete(directory);
    }
  }

  // A directory left holding nothing (its subdirectories all stayed) is not a box.
  for (const [directory, held] of holdings) if (held.length === 0) holdings.delete(directory);
  return holdings;
}

/** The lowest threshold, counting up from the first, that lands at or under MAX_GROUPS. */
export function fold(files: readonly FileNode[]): Folding {
  // A threshold above the file count folds everything into the root, so the
  // loop always ends.
  for (let threshold = FIRST_THRESHOLD; ; threshold++) {
    const holdings = foldAt(files, threshold);
    if (holdings.size <= MAX_GROUPS || threshold > files.length) {
      const groups = [...holdings.entries()]
        .map(([id, held]) => ({ id, files: [...held].sort() }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const groupOf = new Map<RepoPath, RepoPath>();
      for (const group of groups) for (const path of group.files) groupOf.set(path, group.id);
      return { threshold, groups, groupOf };
    }
  }
}

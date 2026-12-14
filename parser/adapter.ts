import type { RepoPath } from "./types.ts";

// Everything a framework knows lives behind this. The parser asks; it never
// checks which framework it's looking at.
export type FrameworkAdapter = {
  readonly name: string;
  /** Directory names the framework generates and that aren't source. */
  readonly ignoredDirectories: readonly string[];
  /** What a file is by the framework's convention, or null if it says nothing. */
  roleOf(path: RepoPath): string | null;
};

// Assumes no framework at all: nothing extra ignored, no file has a role.
export const noFrameworkAdapter: FrameworkAdapter = {
  name: "none",
  ignoredDirectories: [],
  roleOf: () => null,
};

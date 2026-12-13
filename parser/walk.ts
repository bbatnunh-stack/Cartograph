import { readdirSync, readFileSync, statSync, type Dirent } from "node:fs";
import path from "node:path";
import type { RepoPath } from "./types.ts";

export const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

// Selection is by whole directory, never by ranking files. Dropping single files
// leaves imports pointing at nodes that don't exist; dropping a directory is one
// visible line in the coverage report. These names are package-manager and
// build-output conventions shared across tools, not any one framework's.
const ALWAYS_IGNORED = new Map<string, string>([
  ["node_modules", "installed dependencies"],
  ["dist", "conventional build output"],
  ["build", "conventional build output"],
  ["out", "conventional build output"],
  ["coverage", "test coverage output"],
]);

export type WalkedFile = {
  path: RepoPath;
  absolutePath: string;
  symlink: boolean;
};

export type WalkResult = {
  files: WalkedFile[];
  excludedDirectories: { path: RepoPath; reason: string }[];
  /** package.json "name" → directory, for packages that live inside the repository. */
  workspacePackages: Map<string, string>;
};

export function toRepoPath(root: string, absolutePath: string): RepoPath {
  return path.relative(root, absolutePath).split(path.sep).join("/");
}

export function isSourceFile(name: string): boolean {
  return SOURCE_EXTENSIONS.some((extension) => name.endsWith(extension));
}

export function walkRepository(root: string, adapterIgnored: readonly string[]): WalkResult {
  const result: WalkResult = { files: [], excludedDirectories: [], workspacePackages: new Map() };
  const adapterSet = new Set(adapterIgnored);

  const visit = (directory: string) => {
    let entries: Dirent[];
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      result.excludedDirectories.push({
        path: toRepoPath(root, directory) || ".",
        reason: `unreadable: ${error instanceof Error ? error.message : String(error)}`,
      });
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const absolutePath = path.join(directory, entry.name);
      const repoPath = toRepoPath(root, absolutePath);

      if (entry.isDirectory()) {
        const reason = entry.name.startsWith(".")
          ? "hidden directory"
          : (ALWAYS_IGNORED.get(entry.name) ??
            (adapterSet.has(entry.name) ? "ignored by adapter" : null));
        if (reason) {
          result.excludedDirectories.push({ path: repoPath, reason });
        } else {
          visit(absolutePath);
        }
        continue;
      }

      if (entry.name === "package.json" && entry.isFile()) {
        const name = readPackageName(absolutePath);
        if (name) result.workspacePackages.set(name, directory);
      }

      // A symlinked directory isn't followed: it would either loop or pull in
      // files from outside the repository.
      if (entry.isSymbolicLink()) {
        if (isSourceFile(entry.name)) {
          result.files.push({ path: repoPath, absolutePath, symlink: true });
        } else if (pointsAtDirectory(absolutePath)) {
          result.excludedDirectories.push({ path: repoPath, reason: "symlinked directory, not followed" });
        }
        continue;
      }

      if (entry.isFile() && isSourceFile(entry.name)) {
        result.files.push({ path: repoPath, absolutePath, symlink: false });
      }
    }
  };

  visit(root);
  return result;
}

function pointsAtDirectory(absolutePath: string): boolean {
  try {
    return statSync(absolutePath).isDirectory();
  } catch {
    return false;
  }
}

function readPackageName(packageJsonPath: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, "utf8"));
    if (typeof parsed === "object" && parsed !== null && "name" in parsed) {
      return typeof parsed.name === "string" ? parsed.name : null;
    }
  } catch {
    // An unreadable package.json only means its name can't map workspace imports.
  }
  return null;
}

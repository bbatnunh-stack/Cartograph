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
  /**
   * package.json "name" → directory, for the root package and the workspace
   * members it declares. Any other manifest (an example, a fixture) is not linked
   * by a package manager, so its name must not capture imports of a real package.
   */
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
  const manifests: { name: string; directory: string }[] = [];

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
        if (name) manifests.push({ name, directory });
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

  const members = workspacePatterns(root);
  for (const { name, directory } of manifests) {
    const relative = toRepoPath(root, directory);
    if (relative === "" || isMember(relative, members)) result.workspacePackages.set(name, directory);
  }
  return result;
}

type Patterns = { include: RegExp[]; exclude: RegExp[] };

function isMember(directory: RepoPath, { include, exclude }: Patterns): boolean {
  return include.some((pattern) => pattern.test(directory)) && !exclude.some((pattern) => pattern.test(directory));
}

/** Member globs from package.json "workspaces" and pnpm-workspace.yaml "packages". */
function workspacePatterns(root: string): Patterns {
  const globs: string[] = [];
  const manifest = readJson(path.join(root, "package.json"));
  if (typeof manifest === "object" && manifest !== null && "workspaces" in manifest) {
    const { workspaces } = manifest;
    const list =
      typeof workspaces === "object" && workspaces !== null && "packages" in workspaces ? workspaces.packages : workspaces;
    if (Array.isArray(list)) globs.push(...list.filter((entry): entry is string => typeof entry === "string"));
  }
  globs.push(...pnpmPackages(root));

  const patterns: Patterns = { include: [], exclude: [] };
  for (const glob of globs) {
    const negated = glob.startsWith("!");
    const clean = glob.replace(/^!/, "").replace(/^\.\//, "").replace(/\/+$/, "");
    (negated ? patterns.exclude : patterns.include).push(globToRegExp(clean));
  }
  return patterns;
}

/**
 * The "packages" list of pnpm-workspace.yaml, block or flow style. There is no
 * YAML parser in the project; this reads only that one key, which is all pnpm
 * puts membership in.
 */
function pnpmPackages(root: string): string[] {
  let text: string;
  try {
    text = readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf8");
  } catch {
    return [];
  }
  const unquote = (value: string) => value.trim().replace(/^(['"])(.*)\1$/, "$2");
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^packages\s*:/.test(line));
  if (start === -1) return [];
  const inline = lines[start]?.replace(/^packages\s*:/, "").trim() ?? "";
  if (inline.startsWith("[")) {
    return inline.replace(/^\[|\]$/g, "").split(",").map(unquote).filter(Boolean);
  }
  const packages: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    const item = line.match(/^\s+-\s*(.+?)\s*(#.*)?$/);
    if (!item?.[1]) break;
    packages.push(unquote(item[1]));
  }
  return packages;
}

/** `*` is one path segment, `**` any number of them. */
function globToRegExp(glob: string): RegExp {
  let source = "";
  for (let index = 0; index < glob.length; index++) {
    const character = glob[index] ?? "";
    if (character === "*" && glob[index + 1] === "*") {
      source += ".*";
      index++;
    } else if (character === "*") {
      source += "[^/]*";
    } else {
      source += character.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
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

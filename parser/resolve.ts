import { existsSync } from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";
import { ts } from "ts-morph";
import type { ImportOutcome, RepoPath } from "./types.ts";
import { SOURCE_EXTENSIONS, toRepoPath } from "./walk.ts";

export type ResolverInput = {
  root: string;
  /** Every file that is a node. An internal edge may only point at one of these. */
  nodes: ReadonlySet<RepoPath>;
  excludedDirectories: readonly RepoPath[];
  workspacePackages: ReadonlyMap<string, string>;
};

type ConfigEntry = {
  /** Where `paths` resolve from when there's no baseUrl. */
  directory: string;
  /** The config that governed resolution, for explaining a failure. */
  source: string;
  options: ts.CompilerOptions;
  cache: ts.ModuleResolutionCache;
};

// Used where a directory has no tsconfig/jsconfig above it inside the repository.
const DEFAULT_OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
};

export function createResolver(input: ResolverInput) {
  const { root, nodes, excludedDirectories, workspacePackages } = input;
  const configWarnings: { path: RepoPath; detail: string }[] = [];
  const configByPath = new Map<string, ConfigEntry>();
  const configPathByDirectory = new Map<string, string | null>();

  // TypeScript's own resolver does the work: extensions, index files, paths,
  // package exports and conditions all follow the repository's real config.
  // The one thing it can't know is that a workspace package lives in this
  // repository when nothing is installed, so node_modules/<workspace name> is
  // mapped onto the package's directory, as a package manager would link it.
  const mapWorkspacePath = (fileName: string): string => {
    const normalized = fileName.replace(/\\/g, "/");
    const marker = normalized.lastIndexOf("/node_modules/");
    if (marker === -1) return fileName;
    const rest = normalized.slice(marker + "/node_modules/".length);
    const segments = rest.split("/");
    const name = segments[0]?.startsWith("@") ? segments.slice(0, 2).join("/") : segments[0];
    const directory = name ? workspacePackages.get(name) : undefined;
    if (!name || !directory) return fileName;
    return path.join(directory, rest.slice(name.length));
  };

  const host: ts.ModuleResolutionHost = {
    fileExists: (fileName) => ts.sys.fileExists(mapWorkspacePath(fileName)),
    readFile: (fileName) => ts.sys.readFile(mapWorkspacePath(fileName)),
    // TypeScript checks that node_modules (and a scope folder) exists before
    // looking inside it. In a checkout with nothing installed it doesn't, so
    // the linked workspace packages have to make those directories exist too.
    directoryExists: (directory) => {
      const normalized = directory.replace(/\\/g, "/").replace(/\/$/, "");
      if (workspacePackages.size > 0 && normalized.endsWith("/node_modules")) return true;
      const scope = normalized.match(/\/node_modules\/(@[^/]+)$/)?.[1];
      if (scope && [...workspacePackages.keys()].some((name) => name.startsWith(`${scope}/`))) return true;
      return ts.sys.directoryExists(mapWorkspacePath(directory));
    },
    realpath: (fileName) => {
      const mapped = mapWorkspacePath(fileName);
      return ts.sys.realpath ? ts.sys.realpath(mapped) : mapped;
    },
    getDirectories: (directory) => ts.sys.getDirectories(mapWorkspacePath(directory)),
    getCurrentDirectory: () => root,
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
  };

  const loadConfig = (configPath: string | null): ConfigEntry => {
    const key = configPath ?? "";
    const cached = configByPath.get(key);
    if (cached) return cached;

    let options = DEFAULT_OPTIONS;
    if (configPath) {
      const repoPath = toRepoPath(root, configPath);
      const read = ts.readConfigFile(configPath, ts.sys.readFile);
      if (read.error) {
        configWarnings.push({ path: repoPath, detail: flatten(read.error.messageText) });
      } else {
        // readDirectory returns nothing so parsing a config doesn't enumerate
        // the whole repository just to compute a file list we don't use.
        const parsed = ts.parseJsonConfigFileContent(
          read.config,
          {
            useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
            readDirectory: () => [],
            fileExists: ts.sys.fileExists,
            readFile: ts.sys.readFile,
          },
          path.dirname(configPath),
          undefined,
          configPath,
        );
        const NO_INPUTS_FOUND = 18003;
        for (const error of parsed.errors) {
          if (error.code !== NO_INPUTS_FOUND) {
            configWarnings.push({ path: repoPath, detail: flatten(error.messageText) });
          }
        }
        options = parsed.options;
      }
    }

    // JS and JSON targets must resolve to something even in a TS-only config,
    // or a real import to a .js file would be reported as missing.
    const finalOptions: ts.CompilerOptions = { ...options, allowJs: true, resolveJsonModule: true };
    const entry: ConfigEntry = {
      directory: configPath ? path.dirname(configPath) : root,
      source: configPath ? toRepoPath(root, configPath) : "default options (no tsconfig/jsconfig found)",
      options: finalOptions,
      cache: ts.createModuleResolutionCache(root, (fileName) => fileName, finalOptions),
    };
    configByPath.set(key, entry);
    return entry;
  };

  const nearestConfigPath = (directory: string): string | null => {
    const cached = configPathByDirectory.get(directory);
    if (cached !== undefined) return cached;
    let found: string | null = null;
    for (const name of ["tsconfig.json", "jsconfig.json"]) {
      const candidate = path.join(directory, name);
      if (existsSync(candidate)) {
        found = candidate;
        break;
      }
    }
    if (!found && path.resolve(directory) !== path.resolve(root)) {
      found = nearestConfigPath(path.dirname(directory));
    }
    configPathByDirectory.set(directory, found);
    return found;
  };

  const inExcludedDirectory = (repoPath: RepoPath) =>
    excludedDirectories.find((directory) => repoPath.startsWith(`${directory}/`));

  const resolve = (
    specifier: string,
    fromAbsolutePath: string,
    dynamic: boolean,
  ): ImportOutcome => {
    const fromDirectory = path.dirname(fromAbsolutePath);
    const config = loadConfig(nearestConfigPath(fromDirectory));
    const { options, cache } = config;
    const mode = dynamic
      ? ts.ModuleKind.ESNext
      : ts.getImpliedNodeFormatForFile(
          fromAbsolutePath.replace(/\\/g, "/"),
          cache.getPackageJsonInfoCache(),
          host,
          options,
        );

    const { resolvedModule } = ts.resolveModuleName(
      specifier,
      fromAbsolutePath.replace(/\\/g, "/"),
      options,
      host,
      cache,
      undefined,
      mode,
    );

    if (resolvedModule) {
      const absolute = path.resolve(host.realpath?.(resolvedModule.resolvedFileName) ?? resolvedModule.resolvedFileName);
      const repoPath = toRepoPath(root, absolute);
      const outside = repoPath.startsWith("../") || repoPath === ".." || path.isAbsolute(repoPath);
      if (outside || repoPath.split("/").includes("node_modules")) {
        return { status: "external", package: packageName(specifier) };
      }
      if (nodes.has(repoPath)) {
        return { status: "internal", target: repoPath };
      }
      const excluded = inExcludedDirectory(repoPath);
      if (excluded) {
        return {
          status: "excluded",
          reason: "target-in-excluded-directory",
          detail: `${repoPath} is inside ${excluded}, which isn't walked`,
        };
      }
      if (!SOURCE_EXTENSIONS.some((extension) => repoPath.endsWith(extension))) {
        return { status: "excluded", reason: "non-source-target", detail: `${repoPath} isn't a source file` };
      }
      return {
        status: "unresolved",
        reason: "resolved-to-unwalked-file",
        detail: `resolved to ${repoPath}, which the walk didn't produce`,
      };
    }

    return explainFailure(specifier, fromDirectory, config);
  };

  // Resolution failed. Say why, as precisely as the specifier allows. Nothing
  // here retries with a looser rule: a guess that happens to find a file is
  // exactly the invented edge this parser must never produce.
  const explainFailure = (
    specifier: string,
    fromDirectory: string,
    { options, directory: configDirectory, source }: ConfigEntry,
  ): ImportOutcome => {
    const relative = specifier.startsWith("./") || specifier.startsWith("../") || specifier === "." || specifier === "..";
    if (relative || path.isAbsolute(specifier)) {
      const absolute = path.resolve(fromDirectory, specifier);
      const repoPath = toRepoPath(root, absolute);
      const extension = path.extname(specifier);
      if (extension && !SOURCE_EXTENSIONS.includes(extension) && existsSync(absolute)) {
        return { status: "excluded", reason: "non-source-target", detail: `${repoPath} isn't a source file` };
      }
      return {
        status: "unresolved",
        reason: "file-not-found",
        detail: `no file at ${repoPath} (tried source extensions and index files)`,
      };
    }

    if (specifier.startsWith("node:") || isBuiltin(specifier)) {
      return { status: "external", package: specifier };
    }

    const paths = options.paths ?? {};
    const alias = Object.keys(paths).find((pattern) => matchesPattern(pattern, specifier));
    if (alias) {
      // An alias to an asset (a .png, a .css) is a real file TypeScript won't
      // resolve. Substitute it exactly as the alias says and look; no other
      // locations are tried.
      const extension = path.extname(specifier);
      if (extension && !SOURCE_EXTENSIONS.includes(extension)) {
        // Without baseUrl, paths resolve from the config that declared them, which
        // may be one this config extends. TypeScript records that as pathsBasePath.
        const declaredAt = options["pathsBasePath"];
        const base = options.baseUrl ?? (typeof declaredAt === "string" ? declaredAt : configDirectory);
        const target = (paths[alias] ?? [])
          .map((replacement) => path.resolve(base, substitute(alias, replacement, specifier)))
          .find((candidate) => existsSync(candidate));
        if (target) {
          return {
            status: "excluded",
            reason: "non-source-target",
            detail: `${toRepoPath(root, target)} isn't a source file`,
          };
        }
      }
      return {
        status: "unresolved",
        reason: "alias-target-not-found",
        detail: `matches the path alias "${alias}" but no file exists for it`,
      };
    }

    if (options.baseUrl) {
      const firstSegment = specifier.split("/")[0] ?? specifier;
      if (existsSync(path.join(options.baseUrl, firstSegment))) {
        return {
          status: "unresolved",
          reason: "file-not-found",
          detail: `"${firstSegment}" exists under baseUrl but no file matches "${specifier}"`,
        };
      }
    }

    // A "#" specifier is a package.json "imports" mapping, never a package on the
    // registry. If TypeScript couldn't follow it, the repository's own mapping failed.
    if (specifier.startsWith("#")) {
      return {
        status: "unresolved",
        reason: "file-not-found",
        detail: `no package.json "imports" entry resolves "${specifier}" to an existing file`,
      };
    }

    const name = packageName(specifier);
    const workspaceDirectory = workspacePackages.get(name);
    if (workspaceDirectory) {
      return {
        status: "unresolved",
        reason: "workspace-package-not-resolved",
        detail: `"${name}" is a package in this repository (${toRepoPath(root, workspaceDirectory) || "."}) but "${specifier}" doesn't resolve to an existing file through its package.json under ${source} (custom conditions: ${options.customConditions?.join(", ") || "none"})`,
      };
    }

    return { status: "external", package: name };
  };

  return { resolve, configWarnings };
}

function packageName(specifier: string): string {
  const segments = specifier.split("/");
  return specifier.startsWith("@") ? segments.slice(0, 2).join("/") : (segments[0] ?? specifier);
}

function matchesPattern(pattern: string, specifier: string): boolean {
  const star = pattern.indexOf("*");
  if (star === -1) return pattern === specifier;
  const prefix = pattern.slice(0, star);
  const suffix = pattern.slice(star + 1);
  return specifier.length >= prefix.length + suffix.length && specifier.startsWith(prefix) && specifier.endsWith(suffix);
}

function substitute(pattern: string, replacement: string, specifier: string): string {
  const star = pattern.indexOf("*");
  if (star === -1) return replacement;
  const matched = specifier.slice(star, specifier.length - (pattern.length - star - 1));
  return replacement.replace("*", matched);
}

function flatten(message: string | ts.DiagnosticMessageChain): string {
  return ts.flattenDiagnosticMessageText(message, "\n");
}

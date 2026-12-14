import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { Project, ts, type SourceFile } from "ts-morph";
import { noFrameworkAdapter, type FrameworkAdapter } from "./adapter.ts";
import { extractImportSites } from "./extract.ts";
import { edgesFromImports, fanCounts } from "./graph.ts";
import { createResolver } from "./resolve.ts";
import {
  PARSE_RESULT_VERSION,
  type Coverage,
  type ExcludedReason,
  type FileNode,
  type ImportKind,
  type ImportRecord,
  type ParseResult,
  type SkipReason,
  type StatusCounts,
  type UnresolvedReason,
} from "./types.ts";
import { walkRepository, type WalkedFile } from "./walk.ts";

// Above this a file is almost always generated or bundled, and parsing it would
// dominate the run. It stays a node, so imports of it still resolve.
const MAX_BYTES = 1_000_000;
const EXAMPLES_PER_REASON = 5;

export function parseRepository(
  directory: string,
  adapter: FrameworkAdapter = noFrameworkAdapter,
): ParseResult {
  // The resolver reports targets by their real path, so the root has to be real
  // too, or a root reached through a link would make every internal target look
  // like it sits outside the repository.
  const root = realpathSync(path.resolve(directory));
  if (!statSync(root).isDirectory()) {
    throw new Error(`${root} is not a directory`);
  }

  const walk = walkRepository(root, adapter.ignoredDirectories);
  const nodePaths = new Set(walk.files.map((file) => file.path));
  const resolver = createResolver({
    root,
    nodes: nodePaths,
    excludedDirectories: walk.excludedDirectories.map((entry) => entry.path),
    workspacePackages: walk.workspacePackages,
  });

  // Parsing only: no lib files, no type checking, nothing read from disk by
  // ts-morph itself. Each file's text is handed over as read.
  const project = new Project({
    useInMemoryFileSystem: true,
    skipLoadingLibFiles: true,
    compilerOptions: { allowJs: true, jsx: ts.JsxEmit.Preserve, noLib: true },
  });

  const files: Omit<FileNode, "fanIn" | "fanOut">[] = [];
  const parsed: { file: WalkedFile; sourceFile: SourceFile; index: number }[] = [];

  for (const file of walk.files) {
    const extension = path.extname(file.path);
    const base = {
      path: file.path,
      folder: path.posix.dirname(file.path),
      extension,
      role: adapter.roleOf(file.path),
      syntaxErrors: 0,
    };
    const skip = (reason: SkipReason, detail: string, bytes: number) => {
      files.push({ ...base, bytes, lines: null, sha256: null, parsed: false, skip: { reason, detail } });
    };

    if (file.symlink) {
      skip("symlink", "symlinked file, not followed", lstatSync(file.absolutePath).size);
      continue;
    }

    let text: string;
    let bytes: number;
    try {
      bytes = statSync(file.absolutePath).size;
      if (bytes > MAX_BYTES) {
        skip("too-large", `${bytes} bytes, limit is ${MAX_BYTES}`, bytes);
        continue;
      }
      const buffer = readFileSync(file.absolutePath);
      text = buffer.toString("utf8");
      files.push({
        ...base,
        bytes,
        lines: countLines(text),
        sha256: createHash("sha256").update(buffer).digest("hex"),
        parsed: true,
        skip: null,
      });
    } catch (error) {
      skip("read-error", message(error), 0);
      continue;
    }

    try {
      const sourceFile = project.createSourceFile(`/${file.path}`, text, { overwrite: true });
      parsed.push({ file, sourceFile, index: files.length - 1 });
    } catch (error) {
      const entry = files[files.length - 1];
      if (entry) {
        files[files.length - 1] = { ...entry, parsed: false, skip: { reason: "parse-error", detail: message(error) } };
      }
    }
  }

  const program = project.getProgram().compilerObject;
  const imports: ImportRecord[] = [];

  for (const { file, sourceFile, index } of parsed) {
    const entry = files[index];
    if (entry) {
      entry.syntaxErrors = program.getSyntacticDiagnostics(sourceFile.compilerNode).length;
    }

    for (const site of extractImportSites(sourceFile)) {
      const record: Omit<ImportRecord, "outcome"> = {
        from: file.path,
        specifier: site.specifier ?? site.text,
        kind: site.kind,
        typeOnly: site.typeOnly,
        line: site.line,
      };
      if (site.kind === "require") {
        imports.push({
          ...record,
          outcome: { status: "excluded", reason: "require-not-followed", detail: "require() is reported, not followed, in this phase" },
        });
      } else if (site.specifier === null) {
        imports.push({
          ...record,
          outcome: {
            status: "unresolved",
            reason: "non-literal-specifier",
            detail: `the specifier ${site.text} isn't a string literal, so its target can't be known`,
          },
        });
      } else {
        imports.push({
          ...record,
          outcome: resolver.resolve(site.specifier, file.absolutePath, site.kind === "dynamic-import"),
        });
      }
    }
  }

  const edges = edgesFromImports(imports);
  const fans = fanCounts(
    files.map((file) => file.path),
    edges,
  );
  const fileNodes: FileNode[] = files
    .map((file) => ({ ...file, ...(fans.get(file.path) ?? { fanIn: 0, fanOut: 0 }) }))
    .sort((a, b) => a.path.localeCompare(b.path));

  return {
    version: PARSE_RESULT_VERSION,
    root,
    adapter: adapter.name,
    files: fileNodes,
    edges,
    imports,
    coverage: summarise(fileNodes, imports, walk.excludedDirectories, resolver.configWarnings),
  };
}

function summarise(
  files: readonly FileNode[],
  imports: readonly ImportRecord[],
  excludedDirectories: Coverage["excludedDirectories"],
  configWarnings: Coverage["configWarnings"],
): Coverage {
  const skippedByReason: Partial<Record<SkipReason, number>> = {};
  for (const file of files) {
    if (file.skip) skippedByReason[file.skip.reason] = (skippedByReason[file.skip.reason] ?? 0) + 1;
  }

  const emptyCounts = (): StatusCounts => ({ total: 0, internal: 0, external: 0, excluded: 0, unresolved: 0 });
  const totals = emptyCounts();
  const byKind: Record<ImportKind, StatusCounts> = {
    import: emptyCounts(),
    "re-export": emptyCounts(),
    "dynamic-import": emptyCounts(),
    require: emptyCounts(),
  };
  const excludedByReason: Partial<Record<ExcludedReason, number>> = {};
  const unresolvedByReason: Partial<Record<UnresolvedReason, number>> = {};
  const examples = new Map<ExcludedReason | UnresolvedReason, ImportRecord[]>();

  for (const record of imports) {
    const { outcome } = record;
    totals.total += 1;
    totals[outcome.status] += 1;
    byKind[record.kind].total += 1;
    byKind[record.kind][outcome.status] += 1;

    if (outcome.status === "excluded" || outcome.status === "unresolved") {
      if (outcome.status === "excluded") {
        excludedByReason[outcome.reason] = (excludedByReason[outcome.reason] ?? 0) + 1;
      } else {
        unresolvedByReason[outcome.reason] = (unresolvedByReason[outcome.reason] ?? 0) + 1;
      }
      const list = examples.get(outcome.reason) ?? [];
      if (list.length < EXAMPLES_PER_REASON) list.push(record);
      examples.set(outcome.reason, list);
    }
  }

  const skipped = files.filter((file) => !file.parsed).length;
  return {
    files: { found: files.length, parsed: files.length - skipped, skipped, skippedByReason },
    excludedDirectories,
    imports: {
      ...totals,
      byKind,
      excludedByReason,
      unresolvedByReason,
      examples: [...examples].map(([reason, records]) => ({ reason, records })),
    },
    configWarnings,
  };
}

function countLines(text: string): number {
  if (text.length === 0) return 0;
  const breaks = text.match(/\r\n|\r|\n/g)?.length ?? 0;
  return /(\r\n|\r|\n)$/.test(text) ? breaks : breaks + 1;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

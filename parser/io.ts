import { readFileSync, writeFileSync } from "node:fs";
import {
  EXCLUDED_REASONS,
  IMPORT_KINDS,
  IMPORT_STATUSES,
  PARSE_RESULT_VERSION,
  SKIP_REASONS,
  UNRESOLVED_REASONS,
  type Coverage,
  type Edge,
  type FileNode,
  type ImportOutcome,
  type ImportRecord,
  type ParseResult,
  type StatusCounts,
} from "./types.ts";

export function writeParseResult(result: ParseResult, file: string): void {
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
}

// JSON.parse returns unknown. Every field is checked on the way back in, so a
// file from an older version or a hand edit fails here with the exact path,
// instead of as a confusing undefined three screens later.
export function readParseResult(file: string): ParseResult {
  const value: unknown = JSON.parse(readFileSync(file, "utf8"));
  return parseResult(value, "$");
}

class ShapeError extends Error {}

function fail(at: string, expected: string, value: unknown): never {
  throw new ShapeError(`${at}: expected ${expected}, got ${JSON.stringify(value)?.slice(0, 80)}`);
}

function object(value: unknown, at: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(at, "an object", value);
  return Object.fromEntries(Object.entries(value));
}

function string(value: unknown, at: string): string {
  if (typeof value !== "string") fail(at, "a string", value);
  return value;
}

function number(value: unknown, at: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(at, "a number", value);
  return value;
}

function boolean(value: unknown, at: string): boolean {
  if (typeof value !== "boolean") fail(at, "a boolean", value);
  return value;
}

function oneOf<T extends string>(value: unknown, at: string, allowed: readonly T[]): T {
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) fail(at, `one of ${allowed.join(", ")}`, value);
  return match;
}

function array<T>(value: unknown, at: string, item: (value: unknown, at: string) => T): T[] {
  if (!Array.isArray(value)) fail(at, "an array", value);
  return value.map((entry, index) => item(entry, `${at}[${index}]`));
}

function nullable<T>(value: unknown, at: string, item: (value: unknown, at: string) => T): T | null {
  return value === null ? null : item(value, at);
}

/** A record whose keys must come from `keys`; absent keys stay absent. */
function countsBy<K extends string>(value: unknown, at: string, keys: readonly K[]): Partial<Record<K, number>> {
  const result: Partial<Record<K, number>> = {};
  for (const [key, count] of Object.entries(object(value, at))) {
    result[oneOf(key, `${at} key`, keys)] = number(count, `${at}.${key}`);
  }
  return result;
}

function parseResult(value: unknown, at: string): ParseResult {
  const o = object(value, at);
  if (o.version !== PARSE_RESULT_VERSION) fail(`${at}.version`, String(PARSE_RESULT_VERSION), o.version);
  return {
    version: PARSE_RESULT_VERSION,
    root: string(o.root, `${at}.root`),
    adapter: string(o.adapter, `${at}.adapter`),
    files: array(o.files, `${at}.files`, fileNode),
    edges: array(o.edges, `${at}.edges`, edge),
    imports: array(o.imports, `${at}.imports`, importRecord),
    coverage: coverage(o.coverage, `${at}.coverage`),
  };
}

function fileNode(value: unknown, at: string): FileNode {
  const o = object(value, at);
  return {
    path: string(o.path, `${at}.path`),
    folder: string(o.folder, `${at}.folder`),
    extension: string(o.extension, `${at}.extension`),
    bytes: number(o.bytes, `${at}.bytes`),
    lines: nullable(o.lines, `${at}.lines`, number),
    sha256: nullable(o.sha256, `${at}.sha256`, string),
    parsed: boolean(o.parsed, `${at}.parsed`),
    skip: nullable(o.skip, `${at}.skip`, (skip, skipAt) => {
      const s = object(skip, skipAt);
      return {
        reason: oneOf(s.reason, `${skipAt}.reason`, SKIP_REASONS),
        detail: string(s.detail, `${skipAt}.detail`),
      };
    }),
    syntaxErrors: number(o.syntaxErrors, `${at}.syntaxErrors`),
    role: nullable(o.role, `${at}.role`, string),
    fanIn: number(o.fanIn, `${at}.fanIn`),
    fanOut: number(o.fanOut, `${at}.fanOut`),
  };
}

function edge(value: unknown, at: string): Edge {
  const o = object(value, at);
  return {
    source: string(o.source, `${at}.source`),
    target: string(o.target, `${at}.target`),
    kind: oneOf(o.kind, `${at}.kind`, ["import", "re-export", "dynamic-import"] as const),
  };
}

function outcome(value: unknown, at: string): ImportOutcome {
  const o = object(value, at);
  const status = oneOf(o.status, `${at}.status`, IMPORT_STATUSES);
  switch (status) {
    case "internal":
      return { status, target: string(o.target, `${at}.target`) };
    case "external":
      return { status, package: string(o.package, `${at}.package`) };
    case "excluded":
      return {
        status,
        reason: oneOf(o.reason, `${at}.reason`, EXCLUDED_REASONS),
        detail: string(o.detail, `${at}.detail`),
      };
    case "unresolved":
      return {
        status,
        reason: oneOf(o.reason, `${at}.reason`, UNRESOLVED_REASONS),
        detail: string(o.detail, `${at}.detail`),
      };
  }
}

function importRecord(value: unknown, at: string): ImportRecord {
  const o = object(value, at);
  return {
    from: string(o.from, `${at}.from`),
    specifier: string(o.specifier, `${at}.specifier`),
    kind: oneOf(o.kind, `${at}.kind`, IMPORT_KINDS),
    typeOnly: boolean(o.typeOnly, `${at}.typeOnly`),
    line: number(o.line, `${at}.line`),
    outcome: outcome(o.outcome, `${at}.outcome`),
  };
}

function statusCounts(value: unknown, at: string): StatusCounts {
  const o = object(value, at);
  return {
    total: number(o.total, `${at}.total`),
    internal: number(o.internal, `${at}.internal`),
    external: number(o.external, `${at}.external`),
    excluded: number(o.excluded, `${at}.excluded`),
    unresolved: number(o.unresolved, `${at}.unresolved`),
  };
}

function coverage(value: unknown, at: string): Coverage {
  const o = object(value, at);
  const files = object(o.files, `${at}.files`);
  const imports = object(o.imports, `${at}.imports`);
  const byKind = object(imports.byKind, `${at}.imports.byKind`);
  return {
    files: {
      found: number(files.found, `${at}.files.found`),
      parsed: number(files.parsed, `${at}.files.parsed`),
      skipped: number(files.skipped, `${at}.files.skipped`),
      skippedByReason: countsBy(files.skippedByReason, `${at}.files.skippedByReason`, SKIP_REASONS),
    },
    excludedDirectories: array(o.excludedDirectories, `${at}.excludedDirectories`, (entry, entryAt) => {
      const e = object(entry, entryAt);
      return { path: string(e.path, `${entryAt}.path`), reason: string(e.reason, `${entryAt}.reason`) };
    }),
    imports: {
      ...statusCounts(imports, `${at}.imports`),
      byKind: {
        import: statusCounts(byKind.import, `${at}.imports.byKind.import`),
        "re-export": statusCounts(byKind["re-export"], `${at}.imports.byKind.re-export`),
        "dynamic-import": statusCounts(byKind["dynamic-import"], `${at}.imports.byKind.dynamic-import`),
        require: statusCounts(byKind.require, `${at}.imports.byKind.require`),
      },
      excludedByReason: countsBy(imports.excludedByReason, `${at}.imports.excludedByReason`, EXCLUDED_REASONS),
      unresolvedByReason: countsBy(imports.unresolvedByReason, `${at}.imports.unresolvedByReason`, UNRESOLVED_REASONS),
      examples: array(imports.examples, `${at}.imports.examples`, (entry, entryAt) => {
        const e = object(entry, entryAt);
        return {
          reason: oneOf(e.reason, `${entryAt}.reason`, [...EXCLUDED_REASONS, ...UNRESOLVED_REASONS]),
          records: array(e.records, `${entryAt}.records`, importRecord),
        };
      }),
    },
    configWarnings: array(o.configWarnings, `${at}.configWarnings`, (entry, entryAt) => {
      const e = object(entry, entryAt);
      return { path: string(e.path, `${entryAt}.path`), detail: string(e.detail, `${entryAt}.detail`) };
    }),
  };
}

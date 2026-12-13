// The parser's output. Everything after this phase reads this shape, so it is a
// contract: change it only together with PARSE_RESULT_VERSION.

export const PARSE_RESULT_VERSION = 1;

/** Paths are relative to the repository root, with forward slashes. */
export type RepoPath = string;

export const SKIP_REASONS = ["too-large", "read-error", "symlink", "parse-error"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export type FileNode = {
  path: RepoPath;
  /** The directory that holds the file, "." for the root. Everything groups by this. */
  folder: RepoPath;
  extension: string;
  bytes: number;
  /** Null when the file wasn't read. */
  lines: number | null;
  sha256: string | null;
  parsed: boolean;
  skip: { reason: SkipReason; detail: string } | null;
  /** Syntax errors the parser recovered from; imports were still read. */
  syntaxErrors: number;
  /** What the adapter recognised this file as by convention, or null. */
  role: string | null;
  /** Distinct files that import this one. */
  fanIn: number;
  /** Distinct files this one imports. */
  fanOut: number;
};

export const IMPORT_KINDS = ["import", "re-export", "dynamic-import", "require"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** Edges only come from these. require() is seen and reported, not followed, yet. */
export type EdgeKind = Exclude<ImportKind, "require">;

export const EXCLUDED_REASONS = [
  "require-not-followed",
  "target-in-excluded-directory",
  "non-source-target",
] as const;
export type ExcludedReason = (typeof EXCLUDED_REASONS)[number];

export const UNRESOLVED_REASONS = [
  "file-not-found",
  "alias-target-not-found",
  "workspace-package-not-resolved",
  "non-literal-specifier",
  "resolved-to-unwalked-file",
] as const;
export type UnresolvedReason = (typeof UNRESOLVED_REASONS)[number];

export type ImportOutcome =
  | { status: "internal"; target: RepoPath }
  | { status: "external"; package: string }
  | { status: "excluded"; reason: ExcludedReason; detail: string }
  | { status: "unresolved"; reason: UnresolvedReason; detail: string };

export const IMPORT_STATUSES = ["internal", "external", "excluded", "unresolved"] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

export type ImportRecord = {
  from: RepoPath;
  /** The literal specifier, or the source text when it wasn't a literal. */
  specifier: string;
  kind: ImportKind;
  typeOnly: boolean;
  line: number;
  outcome: ImportOutcome;
};

export type Edge = {
  source: RepoPath;
  target: RepoPath;
  kind: EdgeKind;
};

export type StatusCounts = Record<ImportStatus, number> & { total: number };

export type Coverage = {
  files: {
    /** Source files in walked directories. found = parsed + skipped. */
    found: number;
    parsed: number;
    skipped: number;
    skippedByReason: Partial<Record<SkipReason, number>>;
  };
  /** Directories not walked at all, so their files are not in `found`. */
  excludedDirectories: { path: RepoPath; reason: string }[];
  imports: StatusCounts & {
    byKind: Record<ImportKind, StatusCounts>;
    excludedByReason: Partial<Record<ExcludedReason, number>>;
    unresolvedByReason: Partial<Record<UnresolvedReason, number>>;
    /** Up to a handful of real records per reason, so a count can be checked. */
    examples: { reason: ExcludedReason | UnresolvedReason; records: ImportRecord[] }[];
  };
  /** Config files that couldn't be read, so resolution beneath them used defaults. */
  configWarnings: { path: RepoPath; detail: string }[];
};

export type ParseResult = {
  version: typeof PARSE_RESULT_VERSION;
  root: string;
  adapter: string;
  files: FileNode[];
  edges: Edge[];
  imports: ImportRecord[];
  coverage: Coverage;
};

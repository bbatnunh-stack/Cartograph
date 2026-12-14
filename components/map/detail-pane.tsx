"use client";

import { useMemo, type ReactNode } from "react";
import type { Folding } from "../../graph/fold.ts";
import { summarise, type Neighbours, type Ranked } from "../../graph/neighbours.ts";
import type { Selection } from "../../graph/view.ts";
import type { FileNode, RepoPath } from "../../parser/types.ts";
import { categoriesOf, colourOf } from "./categories.ts";

// Everything here is derived from what the page already holds. Selecting or
// hovering never reaches the network.

/** What the pane says about the repository that isn't in the file and edge lists. */
export type RepositoryFacts = {
  name: string;
  /** The adapter the parser ran with; "none" when no framework was recognised. */
  framework: string;
  imports: { total: number; internal: number };
};

export type Tab = "structure" | "explanation";

/** Rows the summary's ranked lists show before saying how many more there are. */
const SUMMARY_ROWS = 10;

type Props = {
  repository: RepositoryFacts;
  files: readonly FileNode[];
  folding: Folding;
  neighbours: Neighbours;
  selection: Selection | null;
  select(selection: Selection): void;
  hovered: Selection | null;
  hover(target: Selection | null): void;
  tab: Tab;
  setTab(tab: Tab): void;
};

export function DetailPane(props: Props) {
  const { selection, tab, setTab } = props;
  return (
    <aside className="flex min-h-0 flex-col border-l border-border" aria-label="Details">
      {selection === null ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <RepositorySummary {...props} />
        </div>
      ) : (
        <>
          <div role="tablist" className="flex shrink-0 border-b border-border">
            <TabButton id="structure" label="Structure" tab={tab} setTab={setTab} />
            <TabButton id="explanation" label="Explanation" tab={tab} setTab={setTab} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {tab === "explanation" ? (
              <p className="text-text-muted">No explanation has been written for this yet.</p>
            ) : selection.kind === "file" ? (
              <FileStructure {...props} path={selection.path} />
            ) : (
              <FolderStructure {...props} id={selection.id} />
            )}
          </div>
        </>
      )}
    </aside>
  );
}

function TabButton({ id, label, tab, setTab }: { id: Tab; label: string; tab: Tab; setTab(tab: Tab): void }) {
  const active = id === tab;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={() => setTab(id)}
      className={`-mb-px cursor-pointer border-b px-2.5 py-1.5 ${
        active ? "border-accent text-text" : "border-transparent text-text-muted"
      }`}
    >
      {label}
    </button>
  );
}

function RepositorySummary({ repository, files, neighbours, ...rest }: Props) {
  const summary = useMemo(() => summarise(files, neighbours), [files, neighbours]);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="truncate font-mono font-semibold">{repository.name}</div>
        <div className="text-text-muted">
          framework: <span className="font-mono">{repository.framework === "none" ? "none detected" : repository.framework}</span>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <Fact term="files">{files.length}</Fact>
        <Fact term="imports">
          {repository.imports.total}{" "}
          <span className="text-text-muted">({repository.imports.internal} to files in the repo)</span>
        </Fact>
        {/* The parser recovers no routes yet. A count of zero would claim it looked. */}
        <Fact term="routes">
          <span className="text-text-muted">not recovered</span>
        </Fact>
      </dl>
      <RankedList
        title="Most depended on"
        unit="importing"
        ranked={summary.mostDependedOn}
        {...rest}
      />
      <RankedList
        title="Imported by nothing — start reading here"
        unit="imports"
        ranked={summary.importedByNothing}
        {...rest}
      />
      <div>
        <span className="font-mono">{summary.unidentified}</span>{" "}
        <span className="text-text-muted">of {files.length} files no convention could identify</span>
      </div>
    </div>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-text-muted">{term}</dt>
      <dd className="font-mono">{children}</dd>
    </>
  );
}

type PathActions = Pick<Props, "folding" | "select" | "hovered" | "hover">;

function RankedList({ title, unit, ranked, ...actions }: { title: string; unit: string; ranked: Ranked[] } & PathActions) {
  const shown = ranked.slice(0, SUMMARY_ROWS);
  return (
    <section>
      <Heading title={title} count={ranked.length} />
      <ul>
        {shown.map(({ path, count }) => (
          <PathRow key={path} path={path} {...actions}>
            <span className="shrink-0 font-mono text-text-muted" title={`${count} ${unit}`}>
              {count}
            </span>
          </PathRow>
        ))}
      </ul>
      {ranked.length > shown.length && (
        <div className="text-[10px] text-text-muted">{ranked.length - shown.length} more not listed</div>
      )}
    </section>
  );
}

function FileStructure({ path, files, neighbours, ...actions }: Props & { path: RepoPath }) {
  const file = files.find((candidate) => candidate.path === path);
  const dependsOn = neighbours.dependsOn.get(path) ?? [];
  const dependents = neighbours.dependents.get(path) ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="font-mono break-all">{path}</div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <Fact term="kind">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-[1px]" style={{ background: colourOf(file?.extension ?? "") }} />
            {file?.extension || "—"}
          </span>
        </Fact>
        <Fact term="convention">{file?.role ?? <span className="text-text-muted">none identified</span>}</Fact>
        <Fact term="length">
          {file?.lines != null ? (
            `${file.lines} lines · ${formatBytes(file.bytes)}`
          ) : (
            <span className="text-text-muted">not read{file?.skip ? ` (${file.skip.reason})` : ""}</span>
          )}
        </Fact>
      </dl>
      <PathList title="Depends on" paths={dependsOn} empty="Imports no file in the repository." {...actions} />
      <PathList title="Depended on by" paths={dependents} empty="Nothing in the repository imports this." {...actions} />
    </div>
  );
}

function FolderStructure({ id, files, folding }: Pick<Props, "files" | "folding"> & { id: RepoPath }) {
  const kinds = useMemo(() => {
    const inside = new Set(folding.groups.find((group) => group.id === id)?.files ?? []);
    return categoriesOf(files.filter((file) => inside.has(file.path)));
  }, [id, files, folding]);
  const total = kinds.reduce((sum, kind) => sum + kind.count, 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="font-mono break-all">{id === "." ? "(root)" : `${id}/`}</div>
      <section>
        <Heading title="Kinds of file" count={total} />
        <ul>
          {kinds.map((kind) => (
            <li key={kind.name} className="flex h-5 items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-[1px]" style={{ background: kind.colour }} />
              <span className="min-w-0 flex-1 truncate font-mono">{kind.name}</span>
              <span className="font-mono text-text-muted">{kind.count}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Heading({ title, count }: { title: string; count: number }) {
  return (
    <h3 className="mb-0.5 flex items-baseline justify-between text-[10px] text-text-muted">
      <span>{title}</span>
      <span className="font-mono">{count}</span>
    </h3>
  );
}

function PathList({ title, paths, empty, ...actions }: { title: string; paths: readonly RepoPath[]; empty: string } & PathActions) {
  return (
    <section>
      <Heading title={title} count={paths.length} />
      {paths.length === 0 ? (
        <p className="text-text-muted">{empty}</p>
      ) : (
        <ul>
          {paths.map((path) => (
            <PathRow key={path} path={path} {...actions} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PathRow({ path, folding, select, hovered, hover, children }: { path: RepoPath; children?: ReactNode } & PathActions) {
  // Lit when the map's pointer is on this file, or on the folded box holding it.
  const lit =
    (hovered?.kind === "file" && hovered.path === path) ||
    (hovered?.kind === "group" && folding.groupOf.get(path) === hovered.id);
  const slash = path.lastIndexOf("/");
  return (
    <li>
      <button
        type="button"
        title={path}
        onClick={() => {
          // The row is about to be replaced, so it will never see the pointer leave.
          hover(null);
          select({ kind: "file", path });
        }}
        onMouseEnter={() => hover({ kind: "file", path })}
        onMouseLeave={() => hover(null)}
        className={`flex h-5 w-full cursor-pointer items-center gap-2 px-1 text-left font-mono text-[11px] ${
          lit ? "bg-accent/15" : ""
        }`}
      >
        {/* The folder gives way first; the file name is the part that has to stay readable. */}
        <span className="flex min-w-0 flex-1">
          {slash !== -1 && <span className="min-w-0 truncate text-text-muted">{path.slice(0, slash + 1)}</span>}
          <span className="shrink-0">{path.slice(slash + 1)}</span>
        </span>
        {children}
      </button>
    </li>
  );
}

function formatBytes(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

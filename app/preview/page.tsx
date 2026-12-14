import { basename, join } from "node:path";
import type { Metadata } from "next";
import { MapExplorer } from "@/components/map/map-explorer";
import { readParseResult } from "@/parser/io";

export const metadata: Metadata = { title: "Preview — Cartograph" };

// Scaffolding: a parser result checked into the repository, drawn through the
// real interface with no account, database or network. It goes once analyses
// are stored.
const PREVIEW_FILE = join(process.cwd(), "data", "swr.parse.json");

export default function PreviewPage() {
  // Read and checked field by field at build time; a stale file fails the build.
  const result = readParseResult(PREVIEW_FILE);
  return (
    <div className="h-screen">
      <MapExplorer
        repository={{
          name: basename(result.root.replaceAll("\\", "/")),
          framework: result.adapter,
          imports: { total: result.coverage.imports.total, internal: result.coverage.imports.internal },
        }}
        files={result.files}
        edges={result.edges}
      />
    </div>
  );
}

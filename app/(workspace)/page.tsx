import { Suspense } from "react";
import { listAnalyses, type AnalysisListItem } from "@/lib/analyses";
import { getCurrentOrganization } from "@/lib/organization";

async function OrganizationName() {
  const organization = await getCurrentOrganization();
  return <h1 className="font-semibold">{organization.name}</h1>;
}

// UTC and fixed-width so the server render is the same for every viewer and
// rows line up when scanned.
function formatTimestamp(iso: string) {
  return iso.slice(0, 16).replace("T", " ");
}

function formatDuration(start: string, end: string | null) {
  if (!end) return "—";
  const seconds = Math.round((Date.parse(end) - Date.parse(start)) / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function AnalysisRow({ analysis }: { analysis: AnalysisListItem }) {
  return (
    <tr className="border-b border-border">
      <td className="py-1 pr-4 font-mono">
        {analysis.project.repo_owner}/{analysis.project.repo_name}
      </td>
      <td className={`py-1 pr-4 ${analysis.status === "failed" ? "text-danger" : ""}`}>
        {analysis.status}
      </td>
      <td className="py-1 pr-4 font-mono text-text-muted">{formatTimestamp(analysis.created_at)}</td>
      <td className="py-1 pr-4 font-mono text-text-muted">
        {formatDuration(analysis.created_at, analysis.finished_at)}
      </td>
      <td className="py-1 text-text-muted">{analysis.error ?? ""}</td>
    </tr>
  );
}

async function AnalysisList() {
  const analyses = await listAnalyses();

  if (analyses.length === 0) {
    return (
      <p className="text-text-muted">This team hasn&apos;t analysed a repository yet.</p>
    );
  }

  return (
    <table className="w-full border-collapse text-left">
      <thead className="text-text-muted">
        <tr className="border-b border-border">
          <th className="py-1 pr-4 font-normal">Repository</th>
          <th className="py-1 pr-4 font-normal">State</th>
          <th className="py-1 pr-4 font-normal">Started (UTC)</th>
          <th className="py-1 pr-4 font-normal">Took</th>
          <th className="py-1 font-normal">Error</th>
        </tr>
      </thead>
      <tbody>
        {analyses.map((analysis) => (
          <AnalysisRow key={analysis.id} analysis={analysis} />
        ))}
      </tbody>
    </table>
  );
}

export default function WorkspacePage() {
  return (
    <div className="flex flex-col gap-3 p-3">
      <Suspense>
        <OrganizationName />
      </Suspense>
      <Suspense>
        <AnalysisList />
      </Suspense>
    </div>
  );
}

import "server-only";
import { createSupabaseClient } from "@/lib/supabase";

// No organization filter: the policy decides which rows come back, so the
// same query shows a different list after switching organization.
export async function listAnalyses() {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from("analyses")
    .select("id, status, error, created_at, finished_at, project:projects(repo_owner, repo_name)")
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error(`Could not list analyses: ${error.message}`);
  }
  return data;
}

export type AnalysisListItem = Awaited<ReturnType<typeof listAnalyses>>[number];

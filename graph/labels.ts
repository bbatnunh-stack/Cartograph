/**
 * For each path, the shortest run of trailing segments that no other path in
 * the set ends with. Paths compare only against what is passed in, so callers
 * pass exactly what is on screen together.
 */
export function shortestUniqueLabels(paths: readonly string[]): Map<string, string> {
  const segmentsOf = new Map(paths.map((path) => [path, path.split("/")]));
  const tail = (path: string, count: number) => (segmentsOf.get(path) ?? []).slice(-count).join("/");

  // One count of every suffix per length, instead of comparing every pair of paths.
  // A path shorter than the length contributes itself whole, as it would to a pairwise compare.
  const labels = new Map<string, string>();
  let pending = [...new Set(paths)];
  for (let count = 1; pending.length > 0; count++) {
    const frequency = new Map<string, number>();
    for (const path of segmentsOf.keys()) {
      const suffix = tail(path, count);
      frequency.set(suffix, (frequency.get(suffix) ?? 0) + 1);
    }
    pending = pending.filter((path) => {
      const suffix = tail(path, count);
      if (count < (segmentsOf.get(path)?.length ?? 0) && (frequency.get(suffix) ?? 0) > 1) return true;
      labels.set(path, suffix);
      return false;
    });
  }
  return labels;
}

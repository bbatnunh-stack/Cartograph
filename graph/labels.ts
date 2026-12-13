/**
 * For each path, the shortest run of trailing segments that no other path in
 * the set ends with. Paths compare only against what is passed in, so callers
 * pass exactly what is on screen together.
 */
export function shortestUniqueLabels(paths: readonly string[]): Map<string, string> {
  const segmentsOf = new Map(paths.map((path) => [path, path.split("/")]));
  const tail = (path: string, count: number) => (segmentsOf.get(path) ?? []).slice(-count).join("/");

  const labels = new Map<string, string>();
  for (const path of paths) {
    const segments = segmentsOf.get(path) ?? [];
    let count = 1;
    while (count < segments.length && paths.some((other) => other !== path && tail(other, count) === tail(path, count))) {
      count++;
    }
    labels.set(path, tail(path, count));
  }
  return labels;
}

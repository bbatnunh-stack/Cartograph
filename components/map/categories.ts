import type { FileNode } from "../../parser/types.ts";

// A category is a file's extension, exactly as the parser recorded it.
// The main source kinds get a hue; anything else is listed and counted but
// stays grey, so a colour always points at one of a handful of known kinds.

const KIND_COLOURS: Readonly<Record<string, string>> = {
  ".ts": "var(--kind-1)",
  ".tsx": "var(--kind-3)",
  ".js": "var(--kind-5)",
  ".jsx": "var(--kind-2)",
};
const NO_KIND = "var(--kind-none)";

export type Category = { name: string; count: number; colour: string };

/** Most files first; ties by name, so the order never shifts between loads. */
export function categoriesOf(files: readonly FileNode[]): Category[] {
  const counts = new Map<string, number>();
  for (const file of files) counts.set(file.extension, (counts.get(file.extension) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([a, countA], [b, countB]) => countB - countA || (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, count]) => ({ name, count, colour: colourOf(name) }));
}

export function colourOf(extension: string): string {
  return KIND_COLOURS[extension] ?? NO_KIND;
}

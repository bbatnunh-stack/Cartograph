import type { FileNode } from "../../parser/types.ts";

// A category is the role the adapter gave a file. No role is its own category,
// shown as such — never filled in from the path or the extension.

export const UNLABELLED = "unlabelled";
const KIND_COLOURS = ["var(--kind-1)", "var(--kind-2)", "var(--kind-3)", "var(--kind-4)", "var(--kind-5)"];
const NO_KIND = "var(--kind-none)";

export type Category = { name: string; count: number; colour: string };

export function categoriesOf(files: readonly FileNode[]): Category[] {
  const counts = new Map<string | null, number>();
  for (const file of files) counts.set(file.role, (counts.get(file.role) ?? 0) + 1);
  const roles = [...counts.keys()].filter((role): role is string => role !== null).sort();
  const categories = roles.map((role, index) => ({
    name: role,
    count: counts.get(role) ?? 0,
    // Past a handful, hues stop being told apart; reusing one would claim two
    // kinds are the same, so the rest go without.
    colour: KIND_COLOURS[index] ?? NO_KIND,
  }));
  const unlabelled = counts.get(null);
  if (unlabelled) categories.push({ name: UNLABELLED, count: unlabelled, colour: NO_KIND });
  return categories;
}

export function colourOf(role: string | null, categories: readonly Category[]): string {
  return categories.find((category) => category.name === (role ?? UNLABELLED))?.colour ?? NO_KIND;
}

// Usage: node graph/check.ts <parse-result.json>
// Prints the counts the canvas phase is checked on: boxes, files per box, and
// whether every line ends on something that exists — folded, and with each
// folder opened in turn.
import { readParseResult } from "../parser/io.ts";
import { fold, MAX_GROUPS } from "./fold.ts";
import { MORE_HANDLE, NODE_HANDLE, buildView, rowHandle, type Anchor, type MapView } from "./view.ts";

const file = process.argv[2];
if (!file) {
  console.error("usage: node graph/check.ts <parse-result.json>");
  process.exit(1);
}

const result = readParseResult(file);
const folding = fold(result.files);
const paths = new Set(result.files.map((f) => f.path));

console.log(`files            ${result.files.length}`);
console.log(`threshold        ${folding.threshold} (folders holding fewer files were folded into their parent)`);
console.log(
  `boxes            ${folding.groups.length} (limit ${MAX_GROUPS}; one per ${(result.files.length / folding.groups.length).toFixed(1)} files)`,
);

const single = folding.groups.filter((g) => g.files.length < 2);
console.log(`single-file box  ${single.length}${single.length ? `  ${single.map((g) => g.id).join(", ")}` : ""}`);
for (const group of folding.groups) console.log(`  ${String(group.files.length).padStart(4)}  ${group.id}`);

const placed = folding.groups.reduce((sum, g) => sum + g.files.length, 0);
console.log(`files in boxes   ${placed} of ${result.files.length}`);

const dangling = result.edges.filter((e) => !paths.has(e.source) || !paths.has(e.target));
console.log(`\nparser edges     ${result.edges.length}, ${dangling.length} pointing at a file not in the list`);

function anchorExists(view: MapView, anchor: Anchor): boolean {
  const group = view.groups.find((g) => g.id === anchor.group);
  if (!group) return false;
  if (!group.open) return anchor.handle === NODE_HANDLE;
  if (anchor.handle === MORE_HANDLE) return group.hiddenRows > 0;
  return group.rows.some((row) => rowHandle(row.path) === anchor.handle);
}

function broken(view: MapView): number {
  return view.edges.filter((e) => !anchorExists(view, e.source) || !anchorExists(view, e.target)).length;
}

const folded = buildView(result.files, result.edges, folding, new Set());
console.log(`lines, all folded       ${folded.edges.length}, ${broken(folded)} ending on nothing`);

let openedLines = 0;
let openedBroken = 0;
for (const group of folding.groups) {
  const view = buildView(result.files, result.edges, folding, new Set([group.id]));
  openedLines += view.edges.length;
  openedBroken += broken(view);
}
console.log(`lines, each box opened  ${openedLines} across ${folding.groups.length} views, ${openedBroken} ending on nothing`);

const everything = buildView(result.files, result.edges, folding, new Set(folding.groups.map((g) => g.id)));
console.log(`lines, all opened       ${everything.edges.length}, ${broken(everything)} ending on nothing`);

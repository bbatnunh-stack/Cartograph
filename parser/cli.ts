// Usage:
//   node parser/cli.ts <directory> [--out <file.json>]   parse and print coverage
//   node parser/cli.ts --read <file.json>                read a result back, checking every field
import { readParseResult, writeParseResult } from "./io.ts";
import { parseRepository } from "./parse.ts";
import { IMPORT_KINDS, type ParseResult } from "./types.ts";

function main(argv: string[]): void {
  const readIndex = argv.indexOf("--read");
  if (readIndex !== -1) {
    const file = argv[readIndex + 1];
    if (!file) usage("--read needs a file");
    const result = readParseResult(file);
    printSummary(result);
    console.log(
      `\nread back ${file}: shape holds (${result.files.length} files, ${result.edges.length} edges, ${result.imports.length} imports)`,
    );
    return;
  }

  const outIndex = argv.indexOf("--out");
  const out = outIndex === -1 ? null : argv[outIndex + 1];
  if (outIndex !== -1 && !out) usage("--out needs a file");
  const directory = argv.find(
    (argument, index) => !argument.startsWith("--") && (outIndex === -1 || index !== outIndex + 1),
  );
  if (!directory) usage("give a directory to parse");

  const started = performance.now();
  const result = parseRepository(directory);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  printSummary(result);
  console.log(`\nparsed in ${seconds}s`);

  if (out) {
    writeParseResult(result, out);
    console.log(`wrote ${out}`);
  }
}

function printSummary(result: ParseResult): void {
  const { files, imports, excludedDirectories, configWarnings } = result.coverage;
  const folders = new Set(result.files.map((file) => file.folder));

  console.log(`root     ${result.root}`);
  console.log(`adapter  ${result.adapter}`);
  console.log(`\nfiles    found ${files.found} = parsed ${files.parsed} + skipped ${files.skipped}`);
  for (const file of result.files) {
    if (file.skip) console.log(`  skipped  ${file.path}  ${file.skip.reason}: ${file.skip.detail}`);
  }
  const withSyntaxErrors = result.files.filter((file) => file.syntaxErrors > 0);
  if (withSyntaxErrors.length > 0) {
    console.log(`  ${withSyntaxErrors.length} parsed with recovered syntax errors:`);
    for (const file of withSyntaxErrors.slice(0, 10)) console.log(`    ${file.path} (${file.syntaxErrors})`);
  }
  console.log(`folders  ${folders.size} distinct`);

  console.log(`\nnot walked (${excludedDirectories.length} directories)`);
  for (const entry of excludedDirectories.slice(0, 15)) console.log(`  ${entry.path}  ${entry.reason}`);
  if (excludedDirectories.length > 15) console.log(`  … ${excludedDirectories.length - 15} more in the output file`);

  console.log(`\nimports  ${imports.total} seen`);
  console.log(`  ${"kind".padEnd(15)}${["total", "internal", "external", "excluded", "unresolved"].map((h) => h.padStart(11)).join("")}`);
  for (const kind of IMPORT_KINDS) {
    const c = imports.byKind[kind];
    console.log(
      `  ${kind.padEnd(15)}${[c.total, c.internal, c.external, c.excluded, c.unresolved].map((n) => String(n).padStart(11)).join("")}`,
    );
  }
  console.log(
    `  ${"all".padEnd(15)}${[imports.total, imports.internal, imports.external, imports.excluded, imports.unresolved].map((n) => String(n).padStart(11)).join("")}`,
  );

  for (const { reason, records } of imports.examples) {
    const count = result.imports.filter(
      ({ outcome }) => (outcome.status === "excluded" || outcome.status === "unresolved") && outcome.reason === reason,
    ).length;
    console.log(`\n  ${reason} (${count})`);
    for (const record of records) {
      const detail = record.outcome.status === "excluded" || record.outcome.status === "unresolved" ? record.outcome.detail : "";
      console.log(`    ${record.from}:${record.line}  ${record.specifier}  — ${detail}`);
    }
  }

  const internal = imports.internal - imports.byKind.require.internal;
  console.log(`\nedges    ${result.edges.length} (from ${internal} internal imports, duplicates removed)`);

  if (configWarnings.length > 0) {
    console.log(`\nconfig warnings (resolution under these used what could be read)`);
    for (const warning of configWarnings) console.log(`  ${warning.path}  ${warning.detail}`);
  }
}

function usage(problem: string): never {
  console.error(`${problem}\nusage: node parser/cli.ts <directory> [--out <file.json>]\n       node parser/cli.ts --read <file.json>`);
  process.exit(1);
}

main(process.argv.slice(2));

import { Node, SyntaxKind, type SourceFile } from "ts-morph";
import type { ImportKind } from "./types.ts";

export type ImportSite = {
  /** Null when the specifier isn't a string literal, so it can't be followed. */
  specifier: string | null;
  text: string;
  kind: ImportKind;
  typeOnly: boolean;
  line: number;
};

// Reads import sites off the syntax tree. Nothing here resolves anything or
// decides whether a site becomes an edge.
export function extractImportSites(sourceFile: SourceFile): ImportSite[] {
  const sites: ImportSite[] = [];

  for (const declaration of sourceFile.getImportDeclarations()) {
    const named = declaration.getNamedImports();
    const onlyTypeNames =
      named.length > 0 &&
      named.every((specifier) => specifier.isTypeOnly()) &&
      !declaration.getDefaultImport() &&
      !declaration.getNamespaceImport();
    sites.push({
      specifier: declaration.getModuleSpecifierValue(),
      text: declaration.getModuleSpecifier().getText(),
      kind: "import",
      typeOnly: declaration.isTypeOnly() || onlyTypeNames,
      line: declaration.getStartLineNumber(),
    });
  }

  for (const declaration of sourceFile.getExportDeclarations()) {
    const specifier = declaration.getModuleSpecifier();
    if (!specifier) continue; // `export { a }` re-exports nothing from another file.
    const named = declaration.getNamedExports();
    const onlyTypeNames = named.length > 0 && named.every((exported) => exported.isTypeOnly());
    sites.push({
      specifier: declaration.getModuleSpecifierValue() ?? null,
      text: specifier.getText(),
      kind: "re-export",
      typeOnly: declaration.isTypeOnly() || onlyTypeNames,
      line: declaration.getStartLineNumber(),
    });
  }

  sourceFile.forEachDescendant((node) => {
    if (Node.isImportEqualsDeclaration(node)) {
      const reference = node.getModuleReference();
      if (Node.isExternalModuleReference(reference)) {
        const expression = reference.getExpression();
        sites.push({
          specifier: expression ? literalValue(expression) : null,
          text: expression?.getText() ?? reference.getText(),
          kind: "require",
          typeOnly: node.isTypeOnly(),
          line: node.getStartLineNumber(),
        });
      }
      return;
    }

    if (!Node.isCallExpression(node)) return;
    const callee = node.getExpression();
    const isDynamicImport = callee.getKind() === SyntaxKind.ImportKeyword;
    const isRequire = Node.isIdentifier(callee) && callee.getText() === "require";
    if (!isDynamicImport && !isRequire) return;

    const [argument] = node.getArguments();
    if (!argument) return;
    sites.push({
      specifier: literalValue(argument),
      text: argument.getText(),
      kind: isDynamicImport ? "dynamic-import" : "require",
      typeOnly: false,
      line: node.getStartLineNumber(),
    });
  });

  return sites;
}

function literalValue(node: Node): string | null {
  if (Node.isStringLiteral(node) || Node.isNoSubstitutionTemplateLiteral(node)) {
    return node.getLiteralValue();
  }
  return null;
}

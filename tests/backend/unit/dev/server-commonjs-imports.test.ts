import { builtinModules, createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const ENTRY = resolve("api/index.ts");

/** Packages the production function loads at run time, as esbuild sees them from its entry. */
async function externalPackages(): Promise<string[]> {
  const result = await build({
    entryPoints: [ENTRY],
    bundle: true,
    platform: "node",
    format: "cjs",
    packages: "external",
    metafile: true,
    write: false,
    logLevel: "silent",
  });
  const specifiers = new Set<string>();
  for (const input of Object.values(result.metafile.inputs)) {
    for (const imported of input.imports) {
      if (imported.external && !isBuiltin(imported.path)) specifiers.add(imported.path);
    }
  }
  return [...specifiers].sort();
}

function isBuiltin(specifier: string): boolean {
  return specifier.startsWith("node:") || builtinModules.includes(specifier.split("/")[0] ?? "");
}

function nearestPackageType(file: string): string | undefined {
  let dir = dirname(file);
  while (dir !== dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      // Node decides the format from the nearest package.json alone, whatever else it holds.
      const parsed = JSON.parse(readFileSync(manifest, "utf8")) as { type?: unknown };
      return typeof parsed.type === "string" ? parsed.type : undefined;
    }
    dir = dirname(dir);
  }
  return undefined;
}

function loadsAsEsm(file: string): boolean {
  if (file.endsWith(".mjs")) return true;
  if (file.endsWith(".cjs")) return false;
  return nearestPackageType(file) === "module";
}

// Vercel compiles api/index.ts to CommonJS and its loader refuses require() of an ES module,
// so an ESM-only package crashes every request in production while tests and the build pass.
describe("the production function only requires CommonJS packages", () => {
  it("finds the packages the function imports", async () => {
    expect(await externalPackages()).toContain("express");
  });

  it("resolves every imported package to a CommonJS entry", async () => {
    const requireFromEntry = createRequire(ENTRY);
    const esmOnly = (await externalPackages()).filter((specifier) =>
      loadsAsEsm(requireFromEntry.resolve(specifier))
    );
    expect(esmOnly).toEqual([]);
  });
});

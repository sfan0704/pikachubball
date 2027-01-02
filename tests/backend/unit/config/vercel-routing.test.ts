import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const config = z
  .object({ rewrites: z.array(z.object({ source: z.string(), destination: z.string() })) })
  .parse(JSON.parse(readFileSync("vercel.json", "utf8")));

/** Where a deployed request for `path` lands, per the rewrites in vercel.json. */
function destination(path: string): string | undefined {
  return config.rewrites.find(({ source }) => {
    const prefix = source.split("/:path*")[0];
    return source.endsWith("/:path*")
      ? path === prefix || path.startsWith(`${prefix}/`)
      : path === source;
  })?.destination;
}

/**
 * Every client route, read from the router itself so a new screen cannot be
 * added without this test noticing. Route patterns become one concrete path
 * each; the root route is the deployed index itself and needs no rewrite.
 */
function clientRoutes(appSource: string): string[] {
  return [...appSource.matchAll(/<Route path="([^"]+)"/g)]
    .map((match) => match[1].replace(/:[^/]+/g, "466.l.1"))
    .filter((path) => path !== "/");
}

/** Client routes that would 404 on refresh or direct open in production. */
function routesWithoutRewrite(routes: string[]): string[] {
  return routes.filter((path) => destination(path) !== "/index.html");
}

describe("deployed routing", () => {
  it("serves the single-page app for every client route opened directly", () => {
    const routes = clientRoutes(readFileSync("client/src/App.tsx", "utf8"));

    // Guard the derivation itself: if the router stops matching this shape,
    // the list shrinks and the assertion below would pass vacuously.
    expect(routes).toContain("/admin");
    expect(routes).toContain("/admin/activity");
    expect(routesWithoutRewrite(routes)).toEqual([]);
  });

  it("names a client route that has no rewrite", () => {
    expect(routesWithoutRewrite(["/auth", "/planted-screen"])).toEqual(["/planted-screen"]);
  });

  it("keeps API requests on Express and leaves static asset lookup to Vercel", () => {
    expect(destination("/api/leagues/466.l.1/season")).toBe("/api/index");
    expect(destination("/assets/missing.js")).toBeUndefined();
  });

  it("sends the agent connector and its sign-in metadata to Express", () => {
    expect(destination("/mcp")).toBe("/api/index");
    expect(destination("/.well-known/oauth-protected-resource/mcp")).toBe("/api/index");
  });
});

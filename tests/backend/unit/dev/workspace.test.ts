import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { workspace, workspaceConfig } from "../../../../scripts/workspace.mts";

const TRACKED = readFileSync("supabase/config.toml", "utf8");

/** One checkout for every slot, so a check covers every port a workspace can get. */
const EVERY_SLOT = [
  ...new Map(
    Array.from({ length: 2000 }, (_, i) => workspace(`/work/checkout-${i}`)).map((ws) => [
      ws.slot,
      ws,
    ])
  ).values(),
];

describe("workspace", () => {
  it("gives the same checkout the same identity every time", () => {
    expect(workspace("/work/a")).toEqual(workspace("/work/a"));
  });

  it("gives different checkouts different stack names", () => {
    expect(workspace("/work/a").projectId).not.toBe(workspace("/work/b").projectId);
    expect(workspace("/work/a").projectId).toMatch(/^pikachubball-[0-9a-f]{8}$/);
  });

  it("keeps a checkout's ports distinct, and away from the defaults and browser-blocked ports", () => {
    for (const ws of EVERY_SLOT) {
      const ports = Object.values(ws.ports);

      expect(new Set(ports).size).toBe(ports.length);
      for (const port of ports) {
        // Above 10080, the highest port browsers refuse.
        expect((port >= 20000 && port < 21000) || (port >= 23000 && port < 25000)).toBe(true);
      }
    }
  });

  it("keeps every port below the ones Linux uses for outgoing connections (32768–60999)", () => {
    const ports = EVERY_SLOT.flatMap((ws) => Object.values(ws.ports));

    expect(Math.max(...ports)).toBeLessThan(32768);
  });

  it("gives checkouts in different slots non-overlapping port blocks", () => {
    const used = EVERY_SLOT.flatMap((ws) => Object.values(ws.ports));

    expect(EVERY_SLOT).toHaveLength(100);
    expect(new Set(used).size).toBe(used.length);
  });
});

describe("workspaceConfig", () => {
  const ws = workspace("/work/a");
  const config = workspaceConfig(ws, TRACKED);

  it("names the stack after the workspace and keeps the tracked settings", () => {
    expect(config).toContain(`project_id = "${ws.projectId}"`);
    expect(config).not.toContain('project_id = "pikachubball"');
    expect(config).toContain('schemas = ["public"]');
  });

  it("puts the ports into existing tables without repeating them, and adds the rest", () => {
    expect(config.match(/^\[api\]$/gm)).toHaveLength(1);
    expect(config).toMatch(new RegExp(`\\[api\\]\\nport = ${ws.ports.supabaseApi}\\n`));
    expect(config).toMatch(new RegExp(`\\[db\\]\\nport = ${ws.ports.supabaseDb}\\n`));
    for (const table of ["db.pooler", "studio", "local_smtp", "analytics", "edge_runtime"]) {
      expect(config.match(new RegExp(`^\\[${table.replace(".", "\\.")}\\]$`, "gm"))).toHaveLength(
        1
      );
    }
  });
});

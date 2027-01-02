import { describe, expect, it } from "vitest";
import {
  changedMigrations,
  migrationVersions,
  outOfOrderMigrations,
} from "../../../../scripts/release/migration-order.mts";

const main = ["20261019000000", "20261101000000"];

describe("migration order check", () => {
  it("passes a migration with a later timestamp than main's newest", () => {
    expect(outOfOrderMigrations(main, [...main, "20261102000000"])).toEqual([]);
  });

  it("fails a migration with an earlier timestamp than main's newest", () => {
    expect(outOfOrderMigrations(main, [...main, "20261020000000"])).toEqual([
      { version: "20261020000000", newestOnBase: "20261101000000" },
    ]);
  });

  it("passes a change that adds no migration, and any migration when main has none", () => {
    expect(outOfOrderMigrations(main, main)).toEqual([]);
    expect(outOfOrderMigrations([], ["20261019000000"])).toEqual([]);
  });

  it("reads versions from migration file names the way supabase db push does", () => {
    expect(migrationVersions(["20261019000000_baseline.sql", "README.md"])).toEqual([
      "20261019000000",
    ]);
  });
});

describe("migration immutability check", () => {
  const base = new Map([
    ["20261019000000_baseline.sql", "create table a (id int);\n"],
    ["20261101000000_seed.sql", "insert into a values (1);\n"],
  ]);

  it("passes when base migrations are untouched and a new one is appended", () => {
    const head = new Map([...base, ["20261102000000_more.sql", "create table b (id int);\n"]]);
    expect(changedMigrations(base, head)).toEqual([]);
  });

  it("fails a schema edit to an existing migration", () => {
    const head = new Map(base);
    head.set("20261019000000_baseline.sql", "create table a (id bigint);\n");
    expect(changedMigrations(base, head)).toEqual([
      { name: "20261019000000_baseline.sql", change: "modified" },
    ]);
  });

  it("fails a data-only edit, the case drift cannot see", () => {
    const head = new Map(base);
    head.set("20261101000000_seed.sql", "insert into a values (2);\n");
    expect(changedMigrations(base, head)).toEqual([
      { name: "20261101000000_seed.sql", change: "modified" },
    ]);
  });

  it("fails deleting an existing migration", () => {
    const head = new Map(base);
    head.delete("20261101000000_seed.sql");
    expect(changedMigrations(base, head)).toEqual([
      { name: "20261101000000_seed.sql", change: "deleted" },
    ]);
  });

  it("fails renaming an existing migration, as a delete of the old name", () => {
    const head = new Map(base);
    head.delete("20261101000000_seed.sql");
    head.set("20261101000000_seed_rows.sql", "insert into a values (1);\n");
    expect(changedMigrations(base, head)).toEqual([
      { name: "20261101000000_seed.sql", change: "deleted" },
    ]);
  });
});

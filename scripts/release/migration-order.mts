// Pull request checks on migrations, against the base (origin/main):
//
// 1. Order: every migration a change adds must sort after the newest one on
//    main. `supabase db push` refuses a migration older than production's
//    newest, and so does the release drift check, so an out-of-order file
//    would only fail after merge.
// 2. Immutability: a migration already on main must not be modified, deleted
//    or renamed. An applied migration never re-runs, so an edit either
//    blocks the deploy on drift (schema change) or silently never executes
//    anywhere (data-only or non-public change, which drift cannot see).
//    The fix is always a new migration.
//
//   node scripts/release/migration-order.mts [base-ref]   base-ref defaults to origin/main
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** A migration this change adds that isn't a fresh append after the base's newest one. */
export interface OutOfOrderMigration {
  readonly name: string;
  readonly version: string;
  readonly newestOnBase: string;
}

/**
 * Added migrations (head filenames not on the base) that don't sort after
 * every base version. Determined by filename, not version: a new file
 * reusing an existing version is still an addition, and the version-based
 * ledger cannot apply it as a separate append. Two added files sharing a
 * version are likewise not appends.
 */
export function outOfOrderMigrations(
  baseNames: readonly string[],
  headNames: readonly string[]
): OutOfOrderMigration[] {
  const baseVersions = migrationVersions(baseNames);
  const newestOnBase = [...baseVersions].sort().at(-1);
  if (newestOnBase === undefined) return [];
  const added = headNames.filter((name) => name.endsWith(".sql") && !baseNames.includes(name));
  const addedVersions = migrationVersions(added);
  return added
    .map((name, index) => ({ name, version: addedVersions[index], newestOnBase }))
    .filter(
      ({ version }) =>
        version <= newestOnBase || addedVersions.filter((other) => other === version).length > 1
    );
}

/** The version of each migration file name, as `supabase db push` reads it. */
export function migrationVersions(names: readonly string[]): string[] {
  return names.filter((name) => name.endsWith(".sql")).map((name) => name.split("_")[0]);
}

/** A migration already on the base that this change modified or removed. */
export interface ChangedMigration {
  readonly name: string;
  readonly change: "modified" | "deleted";
}

/**
 * Base migrations whose head contents differ or are missing. A rename shows
 * up as the old name deleted. New head files are not changes; the order
 * check governs those.
 */
export function changedMigrations(
  base: ReadonlyMap<string, string>,
  head: ReadonlyMap<string, string>
): ChangedMigration[] {
  const changed: ChangedMigration[] = [];
  for (const [name, contents] of base) {
    const headContents = head.get(name);
    if (headContents === undefined) changed.push({ name, change: "deleted" });
    else if (headContents !== contents) changed.push({ name, change: "modified" });
  }
  return changed;
}

function baseMigrationNames(root: string, ref: string): string[] {
  const listing = execFileSync("git", ["ls-tree", "--name-only", `${ref}:supabase/migrations`], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return listing.split("\n").filter((line) => line.endsWith(".sql"));
}

/** Contents of each named migration at the base ref. */
function baseMigrationContents(
  root: string,
  ref: string,
  names: readonly string[]
): Map<string, string> {
  return new Map(
    names.map((name) => [
      name,
      execFileSync("git", ["show", `${ref}:supabase/migrations/${name}`], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    ])
  );
}

/** Contents of each named migration in the working tree; missing names are absent. */
function headMigrationContents(root: string, names: readonly string[]): Map<string, string> {
  const contents = new Map<string, string>();
  for (const name of names) {
    const path = join(root, "supabase", "migrations", name);
    if (existsSync(path)) contents.set(name, readFileSync(path, "utf8"));
  }
  return contents;
}

function main(ref: string): void {
  const root = resolve(import.meta.dirname, "../..");
  let baseNames: string[];
  try {
    baseNames = baseMigrationNames(root, ref);
  } catch {
    console.error(
      `Can't read supabase/migrations at ${ref}. Fetch it first: git fetch origin main`
    );
    process.exitCode = 1;
    return;
  }
  const headNames = readdirSync(join(root, "supabase", "migrations"));
  const problems = outOfOrderMigrations(baseNames, headNames);
  for (const problem of problems) {
    console.error(
      `out of order  supabase/migrations/${problem.name} does not sort after ${problem.newestOnBase}, the newest on ${ref}, or reuses a version; rename it with a fresh later timestamp`
    );
  }
  const changed = changedMigrations(
    baseMigrationContents(root, ref, baseNames),
    headMigrationContents(root, baseNames)
  );
  for (const migration of changed) {
    console.error(
      `${migration.change}  supabase/migrations/${migration.name} is already on ${ref} and must not change; ` +
        `applied migrations never re-run, so add a new migration instead`
    );
  }
  if (problems.length === 0 && changed.length === 0) {
    console.log(
      `Every added migration sorts after ${ref}'s newest, and no migration on ${ref} changed.`
    );
  }
  process.exitCode = problems.length === 0 && changed.length === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2] ?? "origin/main");
}

// Local tier only: feature access through the real Data API (PostgREST behind
// Kong) with real GoTrue sessions (FAN-209). The pgTAP suite covers every rule;
// this proves the same rules hold for real sessions and real HTTP requests.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { database, newClient, signUpOwner, type Owner } from "./local-stack";

const tables = ["feature_access", "app_admins", "admin_activity"] as const;

let admin: Owner;
let user: Owner;

beforeAll(async () => {
  await database.connect();
  [admin, user] = await Promise.all([signUpOwner("admin"), signUpOwner("user")]);
  // The runbook's row: only SQL as the database owner can add an admin.
  await database.query("insert into public.app_admins (user_id) values ($1)", [admin.id]);
});

afterAll(async () => {
  await database.query("delete from public.app_admins where user_id = $1", [admin.id]);
  await database.end();
});

describe("feature access through the Data API", () => {
  it.each(tables)("nobody, the admin included, reads or writes %s", async (table) => {
    for (const client of [admin.client, user.client, newClient()]) {
      const read = await client.from(table).select("*").limit(1);
      expect(read.error?.code).toBe("42501");
      const write = await client.from(table).insert({ user_id: user.id });
      expect(write.error?.code).toBe("42501");
    }
  });

  it("lets the admin grant from a live browser session and the user see it", async () => {
    const granted = await admin.client.rpc("admin_grant_access", {
      p_feature: "agent_connector",
      p_user_ids: [user.id],
      p_ends_at: "2099-04-30T00:00:00Z",
      p_note: null,
    });
    expect(granted.error).toBeNull();
    expect(granted.data).toBe(1);

    const access = await user.client.rpc("load_request_access", { p_league_key: null });
    expect(access.data).toMatchObject({ active: true, features: ["agent_connector"] });

    const people = await admin.client.rpc("admin_list_people");
    expect(people.error).toBeNull();
    expect(people.data).toEqual(
      expect.arrayContaining([expect.objectContaining({ user_id: user.id, connected_agents: 0 })])
    );
  });

  it.each([
    ["has ended", "now() - interval '2 days'", "now() - interval '1 second'"],
    ["has not started yet", "now() + interval '1 day'", "null"],
  ])("leaves agent_connector out of features when the grant %s", async (_case, starts, ends) => {
    await database.query(
      `update public.feature_access set starts_at = ${starts}, ends_at = ${ends}
        where user_id = $1 and feature = 'agent_connector'`,
      [user.id]
    );
    const access = await user.client.rpc("load_request_access", { p_league_key: null });
    expect(access.data).toMatchObject({ active: true, features: [] });

    await database.query(
      `update public.feature_access set starts_at = now() - interval '1 day', ends_at = null
        where user_id = $1 and feature = 'agent_connector'`,
      [user.id]
    );
    const restored = await user.client.rpc("load_request_access", { p_league_key: null });
    expect(restored.data).toMatchObject({ features: ["agent_connector"] });
  });

  it("leaves agent_connector out of features once the admin revokes it", async () => {
    const revoked = await admin.client.rpc("admin_revoke_access", {
      p_feature: "agent_connector",
      p_user_id: user.id,
    });
    expect(revoked.error).toBeNull();

    const access = await user.client.rpc("load_request_access", { p_league_key: null });
    expect(access.data).toMatchObject({ active: true, features: [] });
  });

  it("refuses the admin functions to another user and after sign-out", async () => {
    const asUser = await user.client.rpc("admin_list_activity", { p_limit: 10 });
    expect(asUser.error?.code).toBe("42501");

    const {
      data: { session },
    } = await admin.client.auth.getSession();
    if (!session) throw new Error("Synthetic admin has no session");
    expect((await admin.client.auth.signOut({ scope: "local" })).error).toBeNull();
    const replay = await newClient(session.access_token).rpc("admin_list_activity", {
      p_limit: 10,
    });
    expect(replay.error?.code).toBe("42501");
  });
});

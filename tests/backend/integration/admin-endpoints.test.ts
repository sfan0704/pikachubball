import type { SupabaseClient } from "@supabase/supabase-js";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../server/http/app";
import { createAppErrorHandler } from "../../../server/http/composition-root";
import type { FantasyDataSource } from "../../../server/fantasy/fantasy-data-source";
import { createSupabaseAdminAccess } from "../../../server/storage/supabase-admin-access";
import type { OwnerScopedStorage } from "../../../server/storage/yahoo-token-storage";
import type { TeamTable } from "../../../shared/domain";
import { buildTestDependencies, openedRequest } from "../../support/dependencies";

const APP_ORIGIN = "https://basketball.example.test";
const ADMIN = "11111111-1111-4111-8111-111111111111";
const RILEY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MORGAN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LEAGUE = "466.l.100000";

const PEOPLE = [
  {
    user_id: RILEY,
    profile_name: "Riley Ortiz",
    email: "riley@example.test",
    signed_up_at: "2026-12-28T10:00:00+00:00",
    access: [],
    connected_agents: 1,
    leagues: [{ league_key: LEAGUE, team_key: `${LEAGUE}.t.3` }],
  },
  {
    user_id: MORGAN,
    profile_name: null,
    email: null,
    signed_up_at: "2026-12-29T10:00:00+00:00",
    access: [
      {
        feature: "agent_connector",
        source: "admin",
        starts_at: "2026-12-29T10:00:00+00:00",
        ends_at: null,
        granted_at: "2026-12-29T10:00:00+00:00",
        note: null,
      },
    ],
    connected_agents: 0,
    leagues: [{ league_key: "466.l.9", team_key: "466.l.9.t.1" }],
  },
];

type Rpc = (name: string, args?: Record<string, unknown>) => { data: unknown; error: unknown };

/** The admin's database answers; a non-admin's are each refused with 42501, as require_app_admin does. */
const adminDatabase: Rpc = (name) => {
  const answers: Record<string, unknown> = {
    is_app_admin: true,
    admin_list_people: PEOPLE,
    admin_grant_access: 2,
    admin_change_access_end: null,
    admin_revoke_access: null,
    admin_list_activity: [
      {
        at: "2026-12-29T10:00:00+00:00",
        action: "grant",
        user_id: MORGAN,
        feature: "agent_connector",
        ends_at: null,
      },
    ],
  };
  return { data: answers[name], error: null };
};

const notAdminDatabase: Rpc = (name) =>
  name === "is_app_admin"
    ? { data: false, error: null }
    : { data: null, error: { code: "42501", message: "admin only" } };

function supabaseClient(rpc: Rpc, claims: Record<string, string> = { sub: ADMIN }) {
  return {
    auth: { getClaims: async () => ({ data: { claims }, error: null }) },
    rpc: vi.fn(async (name: string, args?: Record<string, unknown>) => rpc(name, args)),
  } as unknown as SupabaseClient & { rpc: ReturnType<typeof vi.fn> };
}

function buildApp(rpc: Rpc = adminDatabase, claims?: Record<string, string>) {
  const client = supabaseClient(rpc, claims);
  const getSeason = vi.fn(
    async () =>
      ({
        teams: [
          { teamKey: `${LEAGUE}.t.3`, managerName: "Riley" },
          { teamKey: `${LEAGUE}.t.4`, managerName: null },
        ],
      }) as unknown as TeamTable
  );
  const ownsLeague = vi.fn(async (leagueKey: string) => leagueKey === LEAGUE);
  const dependencies = buildTestDependencies({
    createSupabaseClient: () => client,
    createAdminAccess: createSupabaseAdminAccess,
    createOwnerStorage: () =>
      ({
        openRequest: openedRequest,
        ownsLeague,
        getYahooToken: async () => undefined,
        getPreferences: async () => ({
          selectedLeagueKey: null,
          selectedTeamKey: null,
          display: {},
        }),
      }) as unknown as OwnerScopedStorage,
    createFantasyDataSource: () => ({ getSeason }) as unknown as FantasyDataSource,
  });
  const app = createApp(dependencies);
  app.use(createAppErrorHandler(dependencies));
  return { app, client, getSeason, ownsLeague };
}

const GRANT = {
  feature: "agent_connector",
  userIds: [RILEY, MORGAN],
  endsAt: "2027-05-01T03:59:59.000Z",
  note: "League beta",
};

const ROUTES = [
  { method: "get", path: "/api/admin/people" },
  { method: "get", path: `/api/admin/people?league=${LEAGUE}` },
  { method: "post", path: "/api/admin/access", body: GRANT },
  {
    method: "patch",
    path: `/api/admin/access/${RILEY}`,
    body: { feature: "agent_connector", endsAt: null },
  },
  { method: "delete", path: `/api/admin/access/${RILEY}?feature=agent_connector` },
  { method: "get", path: "/api/admin/activity" },
] as const;

function send(
  app: ReturnType<typeof buildApp>["app"],
  route: (typeof ROUTES)[number],
  origin = APP_ORIGIN
) {
  const call = request(app)[route.method](route.path).set("Origin", origin);
  return "body" in route ? call.send(route.body) : call;
}

describe("the admin console's API", () => {
  it.each(ROUTES)("answers a non-admin's $method $path with NOT_FOUND", async (route) => {
    const { app, getSeason } = buildApp(notAdminDatabase);
    const response = await send(app, route);

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: "NOT_FOUND" });
    expect(getSeason).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("refuses an agent token on $method $path", async (route) => {
    const { app, client } = buildApp(adminDatabase, { sub: ADMIN, client_id: "c1" });
    const response = await send(app, route);

    expect(response.status).toBe(401);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it.each(ROUTES.filter((route) => route.method !== "get"))(
    "refuses $method $path from another site",
    async (route) => {
      const { app, client } = buildApp();
      const response = await send(app, route, "https://evil.example");

      expect(response.status).toBe(403);
      expect(client.rpc).not.toHaveBeenCalled();
    }
  );

  it("lists everyone, with no nicknames and no league details", async () => {
    const { app, getSeason } = buildApp();
    const response = await request(app).get("/api/admin/people");

    expect(response.status).toBe(200);
    expect(response.body.leagueKey).toBeNull();
    expect(response.body.people).toEqual([
      expect.objectContaining({ userId: RILEY, profileName: "Riley Ortiz", fantasyName: null }),
      expect.objectContaining({
        userId: MORGAN,
        email: null,
        access: [expect.objectContaining({ feature: "agent_connector", endsAt: null })],
      }),
    ]);
    expect(response.body.people[0]).not.toHaveProperty("leagues");
    expect(getSeason).not.toHaveBeenCalled();
  });

  it("keeps the people in the admin's league, with their nickname read from Yahoo", async () => {
    const { app, getSeason } = buildApp();
    const response = await request(app).get(`/api/admin/people?league=${LEAGUE}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      leagueKey: LEAGUE,
      people: [{ userId: RILEY, fantasyName: "Riley" }],
    });
    expect(response.body.people).toHaveLength(1);
    expect(getSeason).toHaveBeenCalledWith(LEAGUE);
  });

  it("refuses a league that isn't the admin's own, before asking Yahoo", async () => {
    const { app, getSeason } = buildApp();
    const response = await request(app).get("/api/admin/people?league=466.l.9");

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "FORBIDDEN" });
    expect(getSeason).not.toHaveBeenCalled();
  });

  it("grants through the database function, with the note and end date", async () => {
    const { app, client } = buildApp();
    const response = await request(app)
      .post("/api/admin/access")
      .set("Origin", APP_ORIGIN)
      .send(GRANT);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ granted: 2 });
    expect(client.rpc).toHaveBeenCalledWith("admin_grant_access", {
      p_feature: "agent_connector",
      p_user_ids: [RILEY, MORGAN],
      p_ends_at: GRANT.endsAt,
      p_note: "League beta",
    });
  });

  it("refuses more than 30 people in one grant before calling the database", async () => {
    const { app, client } = buildApp();
    const userIds = Array.from(
      { length: 31 },
      (_, index) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, "0")}`
    );
    const response = await request(app)
      .post("/api/admin/access")
      .set("Origin", APP_ORIGIN)
      .send({ ...GRANT, userIds });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(client.rpc).not.toHaveBeenCalledWith("admin_grant_access", expect.anything());
  });

  it("refuses a feature that can't be granted", async () => {
    const { app } = buildApp();
    const response = await request(app)
      .post("/api/admin/access")
      .set("Origin", APP_ORIGIN)
      .send({ ...GRANT, feature: "basketball_monster" });

    expect(response.status).toBe(400);
  });

  it.each([
    ["22023", 400, "VALIDATION_ERROR"],
    ["P0002", 404, "NOT_FOUND"],
    ["XX000", 500, "INTERNAL_ERROR"],
  ])("maps the database's %s refusal to %s %s", async (code, status, apiCode) => {
    const { app } = buildApp((name) =>
      name === "admin_change_access_end"
        ? { data: null, error: { code, message: "refused" } }
        : adminDatabase(name)
    );
    const response = await request(app)
      .patch(`/api/admin/access/${RILEY}`)
      .set("Origin", APP_ORIGIN)
      .send({ feature: "agent_connector", endsAt: "2027-01-01T04:59:59.000Z" });

    expect(response.status).toBe(status);
    expect(response.body).toMatchObject({ code: apiCode });
  });

  it("changes an end date and revokes one person", async () => {
    const { app, client } = buildApp();
    const changed = await request(app)
      .patch(`/api/admin/access/${RILEY}`)
      .set("Origin", APP_ORIGIN)
      .send({ feature: "agent_connector", endsAt: null });
    const revoked = await request(app)
      .delete(`/api/admin/access/${RILEY}?feature=agent_connector`)
      .set("Origin", APP_ORIGIN);

    expect([changed.body, revoked.body]).toEqual([{ changed: true }, { changed: true }]);
    expect(client.rpc).toHaveBeenCalledWith("admin_change_access_end", {
      p_feature: "agent_connector",
      p_user_id: RILEY,
      p_ends_at: null,
    });
    expect(client.rpc).toHaveBeenCalledWith("admin_revoke_access", {
      p_feature: "agent_connector",
      p_user_id: RILEY,
    });
  });

  it("refuses an account id that isn't one", async () => {
    const { app } = buildApp();
    const response = await request(app)
      .delete("/api/admin/access/not-an-id?feature=agent_connector")
      .set("Origin", APP_ORIGIN);

    expect(response.status).toBe(400);
  });

  it("lists the latest 100 actions", async () => {
    const { app, client } = buildApp();
    const response = await request(app).get("/api/admin/activity");

    expect(response.body).toEqual({
      activity: [
        {
          at: "2026-12-29T10:00:00+00:00",
          action: "grant",
          userId: MORGAN,
          feature: "agent_connector",
          endsAt: null,
        },
      ],
    });
    expect(client.rpc).toHaveBeenCalledWith("admin_list_activity", { p_limit: 100 });
  });

  it("answers past 30 requests a minute with RATE_LIMITED", async () => {
    const { app } = buildApp();
    for (let i = 0; i < 30; i += 1) {
      await request(app).get("/api/admin/activity").expect(200);
    }

    expect((await request(app).get("/api/admin/activity")).status).toBe(429);
  });
});

describe("GET /api/me for the admin", () => {
  it("says whether the user is the admin", async () => {
    const admin = await request(buildApp().app).get("/api/me");
    const user = await request(buildApp(notAdminDatabase).app).get("/api/me");

    expect(admin.body.isAdmin).toBe(true);
    expect(user.body.isAdmin).toBe(false);
  });
});

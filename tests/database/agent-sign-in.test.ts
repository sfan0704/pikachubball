// Local tier only (FAN-173): an agent signs in through the real local OAuth
// 2.1 server and then uses its token against the real Data API and access
// functions. No secret or service-role key is used by the clients under test.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SupabaseOwnerStorage } from "../../server/storage/supabase-owner-storage";
import { readSignedClaims } from "../../server/http/auth/supabase-auth";
import {
  claimsOf,
  refreshAgent,
  refreshedTokens,
  signInAgent,
  type AgentSignIn,
} from "./agent-oauth";
import { cipher, connect, database, newClient, signUpOwner, type Owner } from "./local-stack";

let ownerA: Owner;
let ownerB: Owner;
let agentA: AgentSignIn;
let agentB: AgentSignIn;

const TABLES = ["yahoo_connections", "user_leagues", "user_preferences", "user_punts"];

function agentStorage(owner: Owner, accessToken: string) {
  return new SupabaseOwnerStorage(newClient(accessToken), owner.id, cipher);
}

beforeAll(async () => {
  await database.connect();
  [ownerA, ownerB] = await Promise.all([signUpOwner("a"), signUpOwner("b")]);
  await Promise.all([connect(ownerA, "a"), connect(ownerB, "b")]);
  await ownerA.storage.replaceUserLeagues([
    {
      leagueKey: "466.l.101",
      teamKey: "466.l.101.t.1",
      name: "A's league",
      season: 2026,
      status: "active",
    },
  ]);
  await ownerB.storage.replaceUserLeagues([
    {
      leagueKey: "466.l.202",
      teamKey: "466.l.202.t.5",
      name: "B's league",
      season: 2026,
      status: "active",
    },
  ]);
  agentA = await signInAgent(ownerA.client, "Agent of A");
  agentB = await signInAgent(ownerB.client, "Agent of B");
});

afterAll(async () => {
  await database.end();
});

describe("an agent's token", () => {
  it("names its agent and its user, with Supabase's usual audience", async () => {
    const claims = await readSignedClaims(newClient(agentA.accessToken), agentA.accessToken);
    expect(claims).toMatchObject({ userId: ownerA.id, clientId: agentA.clientId });
    expect(claimsOf(agentA.accessToken).aud).toBe("authenticated");
  });

  it("reads and writes no table through the Data API", async () => {
    const agent = newClient(agentA.accessToken);
    for (const table of TABLES) {
      const { data, error } = await agent.from(table).select("*");
      expect(error).toBeNull();
      expect(data).toEqual([]);
    }
    const write = await agent.from("user_preferences").insert({ owner_id: ownerA.id });
    expect(write.error?.code).toBe("42501");
    const removal = await agent.rpc("delete_my_account");
    expect(removal.error?.code).toBe("42501");
    await expect(ownerA.storage.listUserLeagues()).resolves.toHaveLength(1);
  });

  it("opens a request as its own user and reaches only that user's league and tokens", async () => {
    const storage = agentStorage(ownerA, agentA.accessToken);
    await expect(storage.openRequest(null)).resolves.toMatchObject({ yahooGuid: ownerA.yahooGuid });
    await expect(storage.getYahooToken(ownerA.id)).resolves.toMatchObject({
      accessToken: "access-secret-a",
    });
    await expect(storage.ownsLeague("466.l.101")).resolves.toBe(true);
    await expect(storage.ownsLeague("466.l.202")).resolves.toBe(false);
  });

  it("reads only its own user's saved punts, and can't save any (FAN-241)", async () => {
    const [league, team] = ["466.l.101", "466.l.101.t.1"];
    const storage = agentStorage(ownerA, agentA.accessToken);
    await expect(storage.getPunts(league, team)).resolves.toBeNull();
    await ownerA.storage.savePunts(league, team, ["5", "19"]);
    await expect(storage.getPunts(league, team)).resolves.toEqual(["5", "19"]);
    await expect(storage.savePunts(league, team, [])).rejects.toThrow("42501");
    await expect(agentStorage(ownerB, agentB.accessToken).getPunts(league, team)).rejects.toThrow(
      "42501"
    );
  });

  it("can save its user's Yahoo refresh, and the browser reads it", async () => {
    const storage = agentStorage(ownerA, agentA.accessToken);
    await storage.openRequest(null);
    const current = await storage.getYahooToken(ownerA.id);
    await storage.saveYahooToken(
      {
        userId: ownerA.id,
        accessToken: "access-2-a",
        refreshToken: "refresh-2-a",
        expiresAt: 1_800_003_600,
      },
      { expectedVersion: current?.version }
    );
    await expect(ownerA.storage.getYahooToken(ownerA.id)).resolves.toMatchObject({
      accessToken: "access-2-a",
    });
  });

  it("keeps working after a refresh, as the same agent", async () => {
    const tokens = await refreshedTokens(await refreshAgent(agentA));
    agentA = { ...agentA, ...tokens };
    expect(claimsOf(tokens.access_token).client_id).toBe(agentA.clientId);
    await expect(
      agentStorage(ownerA, tokens.access_token).openRequest(null)
    ).resolves.toBeDefined();
  });

  it("is not bound to a resource, even when the agent asks (RFC 8707 is not honoured)", async () => {
    const agent = await signInAgent(ownerA.client, "Resource-asking agent", {
      resource: "http://localhost:5000/mcp",
    });
    expect(claimsOf(agent.accessToken).aud).toBe("authenticated");
    await ownerA.client.auth.oauth.revokeGrant({ clientId: agent.clientId });
  });
});

describe("grants are each user's own", () => {
  it("lists only the user's own agents", async () => {
    const a = await ownerA.client.auth.oauth.listGrants();
    const b = await ownerB.client.auth.oauth.listGrants();
    expect(a.data?.map((grant) => grant.client.id)).toEqual([agentA.clientId]);
    expect(b.data?.map((grant) => grant.client.id)).toEqual([agentB.clientId]);
  });

  it("can't revoke another user's agent", async () => {
    await ownerA.client.auth.oauth.revokeGrant({ clientId: agentB.clientId });
    await expect(agentStorage(ownerB, agentB.accessToken).openRequest(null)).resolves.toBeDefined();
    const b = await ownerB.client.auth.oauth.listGrants();
    expect(b.data?.map((grant) => grant.client.id)).toEqual([agentB.clientId]);
  });
});

describe("ending an agent's access", () => {
  it("Disconnect leaves the user's other agent working (FAN-180)", async () => {
    const other = await signInAgent(ownerA.client, "Second agent of A");
    const { error } = await ownerA.client.auth.oauth.revokeGrant({ clientId: other.clientId });
    expect(error).toBeNull();

    await expect(agentStorage(ownerA, other.accessToken).openRequest(null)).rejects.toThrow(
      /no longer active/
    );
    expect((await refreshAgent(other)).status).toBe(400);
    await expect(agentStorage(ownerA, agentA.accessToken).openRequest(null)).resolves.toBeDefined();
  });

  it("Disconnect fails the agent's next request and its refresh", async () => {
    const { error } = await ownerB.client.auth.oauth.revokeGrant({ clientId: agentB.clientId });
    expect(error).toBeNull();
    await expect(agentStorage(ownerB, agentB.accessToken).openRequest(null)).rejects.toThrow(
      /no longer active/
    );
    expect((await refreshAgent(agentB)).status).toBe(400);
  });

  it("Delete my data removes every agent grant", async () => {
    await ownerA.storage.deleteAccount();
    await expect(agentStorage(ownerA, agentA.accessToken).openRequest(null)).rejects.toThrow();
    expect((await refreshAgent(agentA)).status).toBe(400);
    const { rows } = await database.query(
      "select count(*)::int as n from auth.oauth_consents where user_id = $1",
      [ownerA.id]
    );
    expect(rows[0].n).toBe(0);
  });
});

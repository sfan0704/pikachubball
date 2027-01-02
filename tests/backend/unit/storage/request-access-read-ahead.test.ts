import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { AesGcmOwnerTokenCipher } from "../../../../server/storage/owner-token-cipher";
import { SupabaseOwnerStorage } from "../../../../server/storage/supabase-owner-storage";

const OWNER = "23f99d06-30ff-4767-8c41-21510b7fd5d0";
const LEAGUE = "466.l.100000";
const cipher = AesGcmOwnerTokenCipher.fromHex("11".repeat(32));

function connection(version: number) {
  return {
    access_token_ciphertext: cipher.encrypt(OWNER, "access", `access-${version}`),
    refresh_token_ciphertext: cipher.encrypt(OWNER, "refresh", `refresh-${version}`),
    token_expires_at: 1_800_000_000,
    token_version: version,
  };
}

function access(overrides: Record<string, unknown>) {
  return {
    active: true,
    yahoo_guid: "guid-1",
    display_name: null,
    owns_league: null,
    connection: null,
    features: [],
    ...overrides,
  };
}

/**
 * A client whose `load_request_access` answers `opened` first, then each of
 * `later` in turn. Tables are never read: agent tokens can't (FAN-173).
 */
function client(opened: Record<string, unknown>, later: Record<string, unknown>[] = []) {
  const answers = [opened, ...later].map((overrides) => ({
    data: access(overrides),
    error: null,
  }));
  const rpc = vi.fn(async (name: string) =>
    name === "load_request_access"
      ? (answers.shift() ?? { data: null, error: new Error("unexpected read") })
      : { data: null, error: null }
  );
  const from = vi.fn();
  return { rpc, from, supabase: { rpc, from } as unknown as SupabaseClient };
}

describe("what openRequest reads ahead", () => {
  it("answers the opened league's check and the first token read without another call", async () => {
    const { rpc, supabase } = client({ owns_league: true, connection: connection(3) });
    const storage = new SupabaseOwnerStorage(supabase, OWNER, cipher);
    await storage.openRequest(LEAGUE);

    await expect(storage.ownsLeague(LEAGUE)).resolves.toBe(true);
    await expect(storage.getYahooToken(OWNER)).resolves.toMatchObject({
      accessToken: "access-3",
      refreshToken: "refresh-3",
      version: 3,
    });
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("says a league is not the user's when the database said so", async () => {
    const { supabase } = client({ owns_league: false });
    const storage = new SupabaseOwnerStorage(supabase, OWNER, cipher);
    await storage.openRequest(LEAGUE);
    await expect(storage.ownsLeague(LEAGUE)).resolves.toBe(false);
  });

  it("asks the database about any other league, through the access check", async () => {
    const { rpc, from, supabase } = client({ owns_league: true }, [{ owns_league: false }]);
    const storage = new SupabaseOwnerStorage(supabase, OWNER, cipher);
    await storage.openRequest(LEAGUE);
    await expect(storage.ownsLeague("466.l.999")).resolves.toBe(false);
    expect(rpc).toHaveBeenLastCalledWith("load_request_access", { p_league_key: "466.l.999" });
    expect(from).not.toHaveBeenCalled();
  });

  it("reports a disconnected Yahoo account without another call", async () => {
    const { rpc, supabase } = client({ connection: null });
    const storage = new SupabaseOwnerStorage(supabase, OWNER, cipher);
    await storage.openRequest(null);
    await expect(storage.getYahooToken(OWNER)).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledOnce();
  });

  it("reads tokens from the database after the first read, so a refresh race sees the latest", async () => {
    const { rpc, from, supabase } = client({ connection: connection(3) }, [
      { connection: connection(4) },
    ]);
    const storage = new SupabaseOwnerStorage(supabase, OWNER, cipher);
    await storage.openRequest(null);

    await expect(storage.getYahooToken(OWNER)).resolves.toMatchObject({ version: 3 });
    await expect(storage.getYahooToken(OWNER)).resolves.toMatchObject({ version: 4 });
    expect(rpc).toHaveBeenLastCalledWith("load_request_access", { p_league_key: null });
    expect(from).not.toHaveBeenCalled();
  });

  it("fails loudly when a later read finds the session ended", async () => {
    const { supabase } = client({ connection: connection(3) }, []);
    const storage = new SupabaseOwnerStorage(supabase, OWNER, cipher);
    await storage.openRequest(null);
    await storage.getYahooToken(OWNER);
    await expect(storage.getYahooToken(OWNER)).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
  });

  it("drops the read-ahead tokens once the user deletes their account", async () => {
    const { supabase } = client({ connection: connection(3) }, [{ connection: null }]);
    const storage = new SupabaseOwnerStorage(supabase, OWNER, cipher);
    await storage.openRequest(null);
    await storage.deleteAccount();
    await expect(storage.getYahooToken(OWNER)).resolves.toBeUndefined();
  });
});

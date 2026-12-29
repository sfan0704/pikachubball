import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  createSupabaseAgentGrants,
  isSafeAgentRedirect,
} from "../../../../server/http/auth/supabase-agent-grants";

const CLIENT_ID = "9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d";
const ok = (data: unknown) => ({ data, error: null });
const failed = (status: number) => ({ data: null, error: { status, message: "no" } });

function grantsOver(oauth: Record<string, unknown>) {
  return createSupabaseAgentGrants({ auth: { oauth } } as unknown as SupabaseClient);
}

describe("agent grants through Supabase's OAuth server", () => {
  it("lists grants by agent name and when they were allowed", async () => {
    const grants = grantsOver({
      listGrants: vi.fn(async () =>
        ok([
          {
            client: { id: CLIENT_ID, name: "Claude" },
            scopes: ["email"],
            granted_at: "2026-12-27T10:30:16Z",
          },
          { client: { id: CLIENT_ID, name: "  " }, scopes: [], granted_at: "2026-12-27T11:00:00Z" },
        ])
      ),
    });
    await expect(grants.list()).resolves.toEqual([
      { clientId: CLIENT_ID, name: "Claude", allowedAt: "2026-12-27T10:30:16Z" },
      { clientId: CLIENT_ID, name: "Unnamed agent", allowedAt: "2026-12-27T11:00:00Z" },
    ]);
  });

  it("revokes by client id", async () => {
    const revokeGrant = vi.fn(async () => ok({}));
    await grantsOver({ revokeGrant }).revoke(CLIENT_ID);
    expect(revokeGrant).toHaveBeenCalledWith({ clientId: CLIENT_ID });
  });

  it("describes a pending sign-in by agent name and redirect host", async () => {
    const grants = grantsOver({
      getAuthorizationDetails: vi.fn(async () =>
        ok({
          authorization_id: "4xtrupa6wugcofkvd2bhefcdy5p2fju3",
          redirect_uri: "https://claude.ai/api/mcp/auth_callback",
          client: { id: CLIENT_ID, name: "Claude" },
          user: { id: "u", email: "e" },
          scope: "email",
        })
      ),
    });
    await expect(grants.details("4xtrupa6wugcofkvd2bhefcdy5p2fju3")).resolves.toEqual({
      status: "pending",
      agentName: "Claude",
      redirectHost: "claude.ai",
    });
  });

  it.each([
    ["a right-to-left override that flips the name", "Claude\u202e reganaM", "Claude reganaM"],
    ["zero-width and tag characters", "Cl\u200baude\u{e0041}\u{e0042}", "Claude"],
    [
      "line breaks that push the page's words away",
      "Claude\n\n\nPikachu approved",
      "Claude Pikachu approved",
    ],
    ["a name too long to read", "A".repeat(500), `${"A".repeat(39)}…`],
    ["nothing but hidden characters", "\u200b\u202e", "Unnamed agent"],
  ])("shows an agent name with %s cleaned and capped", async (_case, name, shown) => {
    const grants = grantsOver({
      listGrants: vi.fn(async () =>
        ok([{ client: { id: CLIENT_ID, name }, granted_at: "2026-12-27T10:30:16Z" }])
      ),
      getAuthorizationDetails: vi.fn(async () =>
        ok({
          authorization_id: "4xtrupa6wugcofkvd2bhefcdy5p2fju3",
          redirect_uri: "https://claude.ai/api/mcp/auth_callback",
          client: { id: CLIENT_ID, name },
        })
      ),
    });
    expect((await grants.list())[0]?.name).toBe(shown);
    await expect(grants.details("4xtrupa6wugcofkvd2bhefcdy5p2fju3")).resolves.toMatchObject({
      agentName: shown,
    });
  });

  it("keeps real agent names in any language, with emoji, as registered", async () => {
    const name = "皮卡丘打籃球 🏀 Agent 👨‍👩‍👧 Café";
    const grants = grantsOver({
      listGrants: vi.fn(async () =>
        ok([{ client: { id: CLIENT_ID, name }, granted_at: "2026-12-27T10:30:16Z" }])
      ),
    });
    expect((await grants.list())[0]?.name).toBe(name);
  });

  it.each([
    ["a look-alike letter, shown as its punycode", "https://clаude.ai/cb", "xn--clude-5ve.ai"],
    [
      "a user-info prefix, shown as the real host",
      "https://claude.ai@evil.example/cb",
      "evil.example",
    ],
  ])("shows the redirect host for %s", async (_case, redirectUri, host) => {
    const grants = grantsOver({
      getAuthorizationDetails: vi.fn(async () =>
        ok({
          authorization_id: "4xtrupa6wugcofkvd2bhefcdy5p2fju3",
          redirect_uri: redirectUri,
          client: { id: CLIENT_ID, name: "Claude" },
        })
      ),
    });
    await expect(grants.details("4xtrupa6wugcofkvd2bhefcdy5p2fju3")).resolves.toMatchObject({
      redirectHost: host,
    });
  });

  it("sends the browser straight back when the agent was already allowed", async () => {
    const grants = grantsOver({
      getAuthorizationDetails: vi.fn(async () =>
        ok({ redirect_url: "https://claude.ai/api/mcp/auth_callback?code=c" })
      ),
    });
    await expect(grants.details("4xtrupa6wugcofkvd2bhefcdy5p2fju3")).resolves.toEqual({
      status: "decided",
      redirectUrl: "https://claude.ai/api/mcp/auth_callback?code=c",
    });
  });

  it("approves or denies without Supabase redirecting the server", async () => {
    const approveAuthorization = vi.fn(async () =>
      ok({ redirect_url: "https://a.example/cb?code=c" })
    );
    const denyAuthorization = vi.fn(async () =>
      ok({ redirect_url: "https://a.example/cb?error=e" })
    );
    const grants = grantsOver({ approveAuthorization, denyAuthorization });

    await expect(grants.decide("id1234567", "approve")).resolves.toBe(
      "https://a.example/cb?code=c"
    );
    await expect(grants.decide("id1234567", "deny")).resolves.toBe("https://a.example/cb?error=e");
    expect(approveAuthorization).toHaveBeenCalledWith("id1234567", { skipBrowserRedirect: true });
    expect(denyAuthorization).toHaveBeenCalledWith("id1234567", { skipBrowserRedirect: true });
  });

  // FAN-214: whoever registers an agent chooses where the consent page sends the browser.
  it.each([
    "javascript:alert(document.cookie)",
    "JavaScript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "blob:https://pikachubball.vercel.app/0b8e",
    "about:blank",
    "http://evil.example/cb",
    "http://127.0.0.1.evil.example/cb",
  ])("refuses to send the browser to %s", async (address) => {
    expect(isSafeAgentRedirect(address)).toBe(false);
    const grants = grantsOver({
      getAuthorizationDetails: vi.fn(async () => ok({ redirect_url: address })),
      approveAuthorization: vi.fn(async () => ok({ redirect_url: address })),
    });
    await expect(grants.details("id1234567")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(grants.decide("id1234567", "approve")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("refuses a pending sign-in whose agent registered an unsafe return address", async () => {
    const grants = grantsOver({
      getAuthorizationDetails: vi.fn(async () =>
        ok({
          authorization_id: "4xtrupa6wugcofkvd2bhefcdy5p2fju3",
          redirect_uri: "javascript:alert(1)",
          client: { id: CLIENT_ID, name: "Claude" },
        })
      ),
    });
    await expect(grants.details("4xtrupa6wugcofkvd2bhefcdy5p2fju3")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it.each([
    "https://claude.ai/api/mcp/auth_callback?code=c",
    "http://localhost:33418/callback?code=c",
    "http://127.0.0.1:8080/cb",
    "http://[::1]:8080/cb",
    "cursor://anysphere.cursor-mcp/oauth/callback?code=c",
  ])("sends the browser to %s", async (address) => {
    expect(isSafeAgentRedirect(address)).toBe(true);
    const grants = grantsOver({
      approveAuthorization: vi.fn(async () => ok({ redirect_url: address })),
    });
    await expect(grants.decide("id1234567", "approve")).resolves.toBe(address);
  });

  it("turns an unknown or answered request into NOT_FOUND and anything else into a failure", async () => {
    const grants = grantsOver({
      getAuthorizationDetails: vi.fn(async () => failed(404)),
      approveAuthorization: vi.fn(async () => failed(400)),
      listGrants: vi.fn(async () => failed(500)),
      revokeGrant: vi.fn(async () => ({ data: null, error: { message: "network" } })),
    });
    await expect(grants.details("x")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(grants.decide("x", "approve")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(grants.list()).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
      message: "Supabase grant list failed (500)",
    });
    await expect(grants.revoke(CLIENT_ID)).rejects.toThrow("(unknown)");
  });
});

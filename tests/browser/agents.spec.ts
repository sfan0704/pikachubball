import { createHash, randomBytes } from "node:crypto";
import { accessibilityViolations, expect, openAccount, signIn, test, useTheme } from "./support";

// FAN-173: an agent's sign-in reaches the consent page, the user allows it, and
// it then shows in Account → Agents until the user disconnects it.

/** This workspace's local Supabase stack; playwright.config.mts sets it. */
function supabase(): string {
  const url = process.env.E2E_SUPABASE_URL;
  if (!url)
    throw new Error(
      "E2E_SUPABASE_URL is unset; run the browser tests through playwright.config.mts"
    );
  return url;
}
const AGENT_CALLBACK = "http://127.0.0.1:9/callback";

/** What an MCP client does before the browser opens: register, then start a PKCE sign-in. */
async function startAgentSignIn(name: string): Promise<string> {
  const registration = await fetch(`${supabase()}/auth/v1/oauth/clients/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [AGENT_CALLBACK],
      token_endpoint_auth_method: "none",
    }),
  });
  const { client_id } = (await registration.json()) as { client_id: string };
  const verifier = randomBytes(32).toString("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: AGENT_CALLBACK,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "browser-test",
  });
  const authorize = await fetch(`${supabase()}/auth/v1/oauth/authorize?${query}`, {
    redirect: "manual",
  });
  return (
    new URL(authorize.headers.get("location") ?? "").searchParams.get("authorization_id") ?? ""
  );
}

for (const theme of ["light", "dark"] as const) {
  test(`an agent is allowed on the consent page, listed in Agents and disconnected (${theme})`, async ({
    page,
  }) => {
    await useTheme(page, theme);
    await signIn(page);
    const name = `Browser test agent ${theme}`;
    const authorizationId = await startAgentSignIn(name);
    // Where the agent would take over; the test only needs to see the code arrive.
    await page.route(`${AGENT_CALLBACK}**`, (route) =>
      route.fulfill({ status: 200, contentType: "text/plain", body: "Back at the agent" })
    );

    await page.goto(`/oauth/consent?authorization_id=${authorizationId}`);
    await expect(
      page.getByRole("heading", { name: `Allow ${name} to read your leagues?` })
    ).toBeVisible();
    await expect(page.getByText("127.0.0.1:9")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.getByRole("button", { name: "Allow" }).click();
    await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:9\/callback\?code=.+&state=browser-test$/);

    await page.goto("/");
    await (await openAccount(page)).getByRole("menuitem", { name: "Agents" }).click();
    const dialog = page.getByRole("dialog", { name: "Agents" });
    await expect(dialog.getByTestId("agents-server-url")).toHaveText(/\/mcp$/);
    const row = dialog.getByTestId("agent-row").filter({ hasText: name });
    await expect(row).toContainText("Allowed");
    expect(await accessibilityViolations(page)).toEqual([]);

    await row.getByRole("button", { name: `Disconnect ${name}` }).click();
    await expect(row).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Account" })).toBeFocused();
  });
}

test("a consent link without a request id says so", async ({ page }) => {
  await signIn(page);
  await page.goto("/oauth/consent");
  await expect(page.getByRole("alert")).toHaveText("Start connecting again from your agent.");
  expect(await accessibilityViolations(page)).toEqual([]);
});

import { createHash, randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { accessibilityViolations, expect, openAccount, signIn, test, useTheme } from "./support";

// FAN-173: an agent's sign-in reaches the consent page, the user allows it, and
// it then shows in Account → Agents until the user disconnects it. Agent access
// is invite-only (FAN-211): Manager B has the seed's grant, Manager A has none.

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

/** An agent's sign-in, waiting for the user's answer on the consent page. */
interface PendingSignIn {
  authorizationId: string;
  clientId: string;
  verifier: string;
}

/** What an MCP client does before the browser opens: register, then start a PKCE sign-in. */
async function startAgentSignIn(name: string): Promise<PendingSignIn> {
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
  const consent = new URL(authorize.headers.get("location") ?? "");
  return {
    authorizationId: consent.searchParams.get("authorization_id") ?? "",
    clientId: client_id,
    verifier,
  };
}

/** Connects an agent the whole way, choosing Allow in `page`; returns its access token. */
async function connectAgent(page: Page, name: string): Promise<string> {
  const { authorizationId, clientId, verifier } = await startAgentSignIn(name);
  await page.goto(`/oauth/consent?authorization_id=${authorizationId}`);
  await page.getByRole("button", { name: "Allow" }).click();
  await page.waitForURL(`${AGENT_CALLBACK}**`);
  const response = await fetch(`${supabase()}/auth/v1/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: new URL(page.url()).searchParams.get("code") ?? "",
      redirect_uri: AGENT_CALLBACK,
      client_id: clientId,
      code_verifier: verifier,
    }),
  });
  return ((await response.json()) as { access_token: string }).access_token;
}

/** The HTTP status an agent gets when it asks Pikachu for its tools. */
async function askForTools(baseURL: string | undefined, accessToken: string): Promise<number> {
  const response = await fetch(`${baseURL}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  return response.status;
}

/** Where the agent would take over; the tests only need to see the code arrive. */
async function standInForAgent(page: Page) {
  await page.route(`${AGENT_CALLBACK}**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/plain", body: "Back at the agent" })
  );
}

for (const theme of ["light", "dark"] as const) {
  test(`an agent is allowed on the consent page, listed in Agents and disconnected (${theme})`, async ({
    page,
  }) => {
    await useTheme(page, theme);
    await signIn(page, "b");
    const name = `Browser test agent ${theme}`;
    const { authorizationId } = await startAgentSignIn(name);
    await standInForAgent(page);

    await page.goto(`/oauth/consent?authorization_id=${authorizationId}`);
    await expect(
      page.getByRole("heading", { name: `Allow “${name}” to read your leagues?` })
    ).toBeVisible();
    await expect(page.getByText("127.0.0.1:9")).toBeVisible();
    await expect(page.getByText("Signed in with Yahoo as Manager B.")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.getByRole("button", { name: "Allow" }).click();
    await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:9\/callback\?code=.+&state=browser-test$/);

    await page.goto("/");
    await (await openAccount(page)).getByRole("menuitem", { name: "Agents" }).click();
    const dialog = page.getByRole("dialog", { name: "Agents" });
    await dialog.getByText("Advanced setup").click();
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

test("the setup prompt is copied whole, with this app's address", async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, "b");
  await (await openAccount(page)).getByRole("menuitem", { name: "Agents" }).click();
  const dialog = page.getByRole("dialog", { name: "Agents" });

  // The window takes focus itself, so no focus ring outlines it on opening.
  await expect(dialog).toBeFocused();
  // Both boxes are read in one go: the window may still be sliding in, and two
  // separate reads would catch it at two different places.
  const gap = await dialog.evaluate((element) => {
    const rect = (label: string) => {
      const found = element.querySelector(`[aria-label="${label}"]`);
      if (found === null) {
        throw new Error(`${label} is not in the window`);
      }
      return found.getBoundingClientRect();
    };
    const [box, icon] = [rect("Setup prompt"), rect("Copy prompt")];
    return { top: icon.top - box.top, right: box.right - icon.right };
  });
  expect(gap.top).toBeLessThan(6);
  expect(gap.right).toBeLessThan(6);
  await dialog.getByRole("button", { name: "Copy prompt" }).click();

  await expect(dialog.getByText("Copied.")).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`remote MCP server at ${baseURL}/mcp`);
  expect(copied).toMatch(/list the Pikachu tools to show it works\.$/);
});

test("disconnecting one of two agents leaves the other working (FAN-180)", async ({
  page,
  baseURL,
}) => {
  await signIn(page, "b");
  await standInForAgent(page);
  const leaving = await connectAgent(page, "Leaving agent");
  const staying = await connectAgent(page, "Staying agent");
  expect(await askForTools(baseURL, leaving)).toBe(200);

  await page.goto("/");
  await (await openAccount(page)).getByRole("menuitem", { name: "Agents" }).click();
  const dialog = page.getByRole("dialog", { name: "Agents" });
  const disconnect = (name: string) => dialog.getByRole("button", { name: `Disconnect ${name}` });
  await expect(disconnect("Leaving agent")).toBeInViewport({ ratio: 1 });
  await expect(disconnect("Staying agent")).toBeInViewport({ ratio: 1 });

  await disconnect("Leaving agent").click();
  await expect(disconnect("Leaving agent")).toHaveCount(0);
  expect(await askForTools(baseURL, leaving)).toBe(401);
  expect(await askForTools(baseURL, staying)).toBe(200);

  await disconnect("Staying agent").click();
  await expect(disconnect("Staying agent")).toHaveCount(0);
});

test("a consent link without a request id says so", async ({ page }) => {
  await signIn(page, "b");
  await page.goto("/oauth/consent");
  await expect(page.getByRole("alert")).toHaveText("Start connecting again from your agent.");
  expect(await accessibilityViolations(page)).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  test(`without agent access, Account has no Agents and the consent page refuses (${theme})`, async ({
    page,
  }) => {
    await useTheme(page, theme);
    await signIn(page, "a");
    await expect((await openAccount(page)).getByRole("menuitem")).toHaveText([
      "Sign out",
      "Delete my data",
    ]);
    await page.keyboard.press("Escape");
    const { authorizationId } = await startAgentSignIn(`Uninvited agent ${theme}`);
    await standInForAgent(page);

    await page.goto(`/oauth/consent?authorization_id=${authorizationId}`);
    await expect(page.getByRole("heading", { name: "Agent access is invite-only" })).toBeVisible();
    await expect(page.getByTestId("consent-invite-only")).toHaveText(
      "Signed in as Manager A. This Yahoo account hasn't been invited to use agents with Pikachu yet."
    );
    await expect(page.getByRole("button", { name: "Allow" })).toHaveCount(0);
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:9\/callback\?error=access_denied/);
  });
}

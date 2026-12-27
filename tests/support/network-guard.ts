import { http, HttpResponse, passthrough } from "msw";
import { setupServer } from "msw/node";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Fails any test that reaches the real network. Loopback requests pass
 * through so in-process servers (supertest) keep working; tests mock every
 * other call through `server.use(...)` or module mocks.
 *
 * The guard is a catch-all handler rather than an `onUnhandledRequest`
 * callback: from msw 2.15 on, a callback that throws lets the real request through.
 * `resetHandlers()` keeps it, and handlers added with `use()` run before it.
 */
export const networkGuard = setupServer(
  http.all("*", ({ request }) => {
    if (LOOPBACK_HOSTS.has(new URL(request.url).hostname)) {
      return passthrough();
    }
    console.error(`Unmocked network request in a test: ${request.method} ${request.url}`);
    return HttpResponse.error();
  })
);

/** Starts the guard; called once from the test setup. */
export function startNetworkGuard(): void {
  networkGuard.listen({ onUnhandledFrame: "error" });
}

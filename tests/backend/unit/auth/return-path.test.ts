import { describe, expect, it } from "vitest";
import { safeReturnPath } from "../../../../server/http/auth/return-path";

describe("where sign-in may return to", () => {
  it("returns to the agent consent page with its request id", () => {
    expect(safeReturnPath("/oauth/consent?authorization_id=4xtrupa6wugcofkvd2bhefcdy5p2fju3")).toBe(
      "/oauth/consent?authorization_id=4xtrupa6wugcofkvd2bhefcdy5p2fju3"
    );
  });

  it.each([
    undefined,
    ["/oauth/consent?authorization_id=abc"],
    "https://evil.example/oauth/consent?authorization_id=4xtrupa6wugcofkvd2bhefcdy5p2fju3",
    "//evil.example/oauth/consent?authorization_id=4xtrupa6wugcofkvd2bhefcdy5p2fju3",
    "/leagues/466.l.1",
    "/oauth/consent?authorization_id=short",
    "/oauth/consent?authorization_id=4XTRUPA6WUGCOFKVD2BHEFCDY5P2FJU3",
    "/oauth/consent?authorization_id=4xtrupa6wugcofkvd2bhefcdy5p2fju3&next=//evil.example",
    "/oauth/consent?other=4xtrupa6wugcofkvd2bhefcdy5p2fju3",
  ])("refuses %j", (value) => {
    expect(safeReturnPath(value)).toBeNull();
  });
});

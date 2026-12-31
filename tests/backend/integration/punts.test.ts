import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../../server/http/app";
import { createAppErrorHandler } from "../../../server/http/composition-root";
import type { OwnerScopedStorage } from "../../../server/storage/yahoo-token-storage";
import {
  buildTestDependencies,
  openedRequest,
  signedInSupabaseClient,
} from "../../support/dependencies";

const APP_ORIGIN = "https://basketball.example.test";
const TEAM = "466.l.1.t.2";
const PATH = `/api/leagues/466.l.1/teams/${TEAM}/punts`;

function buildApp({ stored = null as readonly string[] | null, member = true } = {}) {
  const storage = {
    openRequest: openedRequest,
    ownsLeague: vi.fn(async () => member),
    getPunts: vi.fn(async () => stored),
    savePunts: vi.fn(async () => undefined),
  };
  const dependencies = buildTestDependencies({
    createSupabaseClient: () => signedInSupabaseClient,
    createOwnerStorage: () => storage as unknown as OwnerScopedStorage,
  });
  const app = createApp(dependencies);
  app.use(createAppErrorHandler(dependencies));
  const save = (body: object, origin = APP_ORIGIN) =>
    request(app).put(PATH).set("Origin", origin).send(body);
  return { app, storage, save };
}

describe("GET /api/leagues/:key/teams/:team/punts", () => {
  it.each([
    ["the saved punts", ["5", "19"]],
    ["none, when the user chose none", []],
    ["null, when the user never chose", null],
  ])("returns %s", async (_name, stored) => {
    const { app, storage } = buildApp({ stored });
    const response = await request(app).get(PATH);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ statIds: stored });
    expect(storage.getPunts).toHaveBeenCalledWith("466.l.1", TEAM);
  });

  it("refuses a league that isn't the user's, and a team of another league", async () => {
    const { app, storage } = buildApp({ member: false });
    expect((await request(app).get(PATH)).status).toBe(403);
    expect((await request(app).get("/api/leagues/466.l.1/teams/466.l.2.t.2/punts")).status).toBe(
      400
    );
    expect(storage.getPunts).not.toHaveBeenCalled();
  });
});

describe("PUT /api/leagues/:key/teams/:team/punts", () => {
  it.each([[["5", "19"]], [[]]])("saves %j and returns it", async (statIds) => {
    const { storage, save } = buildApp();
    const response = await save({ statIds });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ statIds });
    expect(storage.savePunts).toHaveBeenCalledWith("466.l.1", TEAM, statIds);
  });

  it.each([
    ["a missing list", {}],
    ["a category name", { statIds: ["FG%"] }],
    ["a repeated category", { statIds: ["5", "5"] }],
    ["too many", { statIds: Array.from({ length: 41 }, (_, index) => String(index)) }],
    ["an unknown field", { statIds: [], owner: "someone" }],
  ])("rejects %s", async (_name, body) => {
    const { storage, save } = buildApp();
    expect((await save(body)).status).toBe(400);
    expect(storage.savePunts).not.toHaveBeenCalled();
  });

  it("refuses a league that isn't the user's, and another origin", async () => {
    const outsider = buildApp({ member: false });
    expect((await outsider.save({ statIds: ["5"] })).status).toBe(403);
    expect(outsider.storage.savePunts).not.toHaveBeenCalled();
    const { storage, save } = buildApp();
    expect((await save({ statIds: ["5"] }, "https://evil.example")).status).toBe(403);
    expect(storage.savePunts).not.toHaveBeenCalled();
  });
});

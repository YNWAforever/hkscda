import { expect, test } from "bun:test";

import { sampleCoverage } from "../../../lib/operations/teamCoverage.server.test";
import { createTeamCoverageHandler } from "./team-coverage";

const url = "https://example.invalid/api/admin/team-coverage";

test("team coverage API is a no-store GET scoped to the authenticated actor", async () => {
  const actors: string[] = [];
  const handle = createTeamCoverageHandler({
    authorize: async (request) => {
      const token = request.headers.get("authorization");
      if (!token) throw new Response("Unauthorized", { status: 401 });
      if (token !== "Bearer active") throw new Response("Forbidden", { status: 403 });
      return "actor-1";
    },
    read: async (actor) => {
      actors.push(actor);
      return sampleCoverage;
    },
  });
  expect((await handle(new Request(url, { method: "POST" }))).status).toBe(405);
  expect((await handle(new Request(url))).status).toBe(401);
  expect(
    (await handle(new Request(url, { headers: { authorization: "Bearer forbidden" } }))).status,
  ).toBe(403);
  const permitted = await handle(new Request(url, { headers: { authorization: "Bearer active" } }));
  expect(permitted.status).toBe(200);
  expect(permitted.headers.get("cache-control")).toBe("no-store");
  expect(actors).toEqual(["actor-1"]);
  expect((await permitted.json()) as { coverage: unknown }).toEqual({ coverage: sampleCoverage });
});

test("team coverage API reports an unavailable read without leaking details", async () => {
  const handle = createTeamCoverageHandler({
    authorize: async () => "actor-1",
    read: async () => {
      throw new Error("rpc admin_team_coverage missing");
    },
  });
  const response = await handle(new Request(url));
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.text()).not.toContain("admin_team_coverage");
});

test("team coverage API keeps a 403 when the actor loses access", async () => {
  const handle = createTeamCoverageHandler({
    authorize: async () => "actor-1",
    read: async () => {
      throw Object.assign(new Error("Active admin actor required"), { code: "42501" });
    },
  });
  expect((await handle(new Request(url))).status).toBe(403);
});

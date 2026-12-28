import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import express from "express";
import { afterEach, describe, it } from "mocha";
import { registerPlayerReportRoutes } from "../src/routes/playerReports.js";
import { NotAtTableError, type PlayerReportInput } from "../src/services/playerReports.js";

describe("player report API", () => {
  let server: Server | undefined;
  let calls: PlayerReportInput[];
  afterEach(async () => {
    if (!server) return;
    const closing = once(server, "close");
    server.close();
    await closing;
    server = undefined;
  });

  const valid = { reportedUid: "bob", roomId: "room1", reason: "insult" };

  async function post(body: unknown, options: { token?: string; failure?: Error } = {}) {
    calls = [];
    const app = express();
    app.use(express.json());
    registerPlayerReportRoutes(app, {
      verify: async (token) => { if (token !== "valid") throw new Error("invalid"); return { uid: "alice" }; },
      report: async (input) => { calls.push(input); if (options.failure) throw options.failure; },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const token = options.token ?? "valid";
    return fetch(`http://127.0.0.1:${address.port}/api/players/reports`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  }

  it("takes the reporter from the token, not from the body", async () => {
    assert.equal((await post({ ...valid, reporterUid: "mallory" })).status, 200);
    assert.deepEqual(calls, [{ reporterUid: "alice", ...valid }]);
  });

  it("takes a report about a chat, which has no room", async () => {
    assert.equal((await post({ reportedUid: "bob", reason: "spam" })).status, 200);
    assert.deepEqual(calls, [{ reporterUid: "alice", reportedUid: "bob", reason: "spam" }]);
  });

  for (const token of ["", "wrong"]) {
    it(`rejects ${token ? "an invalid" : "a missing"} token`, async () => {
      assert.equal((await post(valid, { token })).status, 401);
      assert.deepEqual(calls, []);
    });
  }

  for (const change of [{ reportedUid: "alice" }, { reportedUid: "a/b" }, { roomId: "" }, { reason: "boring" }, { reason: null }]) {
    it(`rejects ${JSON.stringify(change)}`, async () => {
      assert.equal((await post({ ...valid, ...change })).status, 400);
      assert.deepEqual(calls, []);
    });
  }

  it("refuses a report about somebody who is not at the table", async () => {
    assert.equal((await post(valid, { failure: new NotAtTableError() })).status, 409);
  });
});

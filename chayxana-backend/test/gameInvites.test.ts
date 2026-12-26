import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import express from "express";
import { afterEach, describe, it } from "mocha";
import { registerGameInviteRoutes } from "../src/routes/gameInvites.js";
import { GameInviteError, type GameInviteInput } from "../src/services/gameInvites.js";

describe("game invite API", () => {
  let server: Server | undefined;
  let calls: GameInviteInput[];
  afterEach(async () => {
    if (!server) return;
    const closing = once(server, "close");
    server.close();
    await closing;
    server = undefined;
  });

  async function post(body: unknown, options: { token?: string; failure?: Error } = {}) {
    calls = [];
    const app = express();
    app.use(express.json());
    registerGameInviteRoutes(app, {
      verify: async (token) => { if (token !== "valid") throw new Error("invalid"); return { uid: "alice" }; },
      send: async (input) => { calls.push(input); if (options.failure) throw options.failure; },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const token = options.token ?? "valid";
    return fetch(`http://127.0.0.1:${address.port}/api/games/invites`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  }

  it("takes the sender from the token, not from the body", async () => {
    const response = await post({ recipientUid: "bob", roomId: "room1", senderUid: "mallory", stake: 1 });
    assert.equal(response.status, 202);
    assert.deepEqual(calls, [{ senderUid: "alice", recipientUid: "bob", roomId: "room1" }]);
  });

  for (const token of ["", "wrong"]) {
    it(`rejects ${token ? "an invalid" : "a missing"} token`, async () => {
      assert.equal((await post({ recipientUid: "bob", roomId: "room1" }, { token })).status, 401);
      assert.deepEqual(calls, []);
    });
  }

  for (const body of [{ recipientUid: "bob" }, { roomId: "room1" }, { recipientUid: "alice", roomId: "room1" },
    { recipientUid: "a/b", roomId: "room1" }, { recipientUid: "bob", roomId: 5 }]) {
    it(`rejects ${JSON.stringify(body)}`, async () => {
      assert.equal((await post(body)).status, 400);
      assert.deepEqual(calls, []);
    });
  }

  it("tells the app why an invite was refused", async () => {
    const response = await post({ recipientUid: "bob", roomId: "room1" }, { failure: new GameInviteError("room_full") });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "room_full" });
  });
});

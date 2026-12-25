import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import express from "express";
import { afterEach, describe, it } from "mocha";
import { registerFriendRequestRoutes } from "../src/routes/friendRequests.js";
import { FriendRequestNotFoundError } from "../src/services/friendRequestNotifications.js";

describe("friend request notification API", () => {
  let server: Server | undefined;
  let calls: Array<{ requesterUid: string; recipientUid: string }>;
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
    registerFriendRequestRoutes(app, {
      verify: async (token) => { if (token !== "valid") throw new Error("invalid"); return { uid: "alice" }; },
      notify: async (input) => { calls.push(input); if (options.failure) throw options.failure; },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const token = options.token ?? "valid";
    return fetch(`http://127.0.0.1:${address.port}/api/friends/requests/notify`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  }

  it("takes the requester from the token, not from the body", async () => {
    const response = await post({ recipientUid: "bob", requesterUid: "mallory" });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { accepted: true });
    assert.deepEqual(calls, [{ requesterUid: "alice", recipientUid: "bob" }]);
  });

  for (const token of ["", "wrong"]) {
    it(`rejects ${token ? "an invalid" : "a missing"} token`, async () => {
      assert.equal((await post({ recipientUid: "bob" }, { token })).status, 401);
      assert.deepEqual(calls, []);
    });
  }

  for (const recipientUid of [undefined, "", 5, "a/b", "alice", "x".repeat(129)]) {
    it(`rejects recipientUid ${JSON.stringify(recipientUid)?.slice(0, 12)}`, async () => {
      assert.equal((await post({ recipientUid })).status, 400);
      assert.deepEqual(calls, []);
    });
  }

  it("returns 404 when there is no pending request", async () => {
    assert.equal((await post({ recipientUid: "bob" }, { failure: new FriendRequestNotFoundError() })).status, 404);
  });
});

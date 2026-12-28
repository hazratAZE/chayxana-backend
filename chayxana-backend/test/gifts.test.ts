import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import express from "express";
import { afterEach, describe, it } from "mocha";
import { registerGiftRoutes } from "../src/routes/gifts.js";
import { GiftError, type GiftInput } from "../src/services/gifts.js";

describe("gift API", () => {
  let server: Server | undefined;
  let calls: GiftInput[];
  afterEach(async () => {
    if (!server) return;
    const closing = once(server, "close");
    server.close();
    await closing;
    server = undefined;
  });

  const gift = { recipientUid: "bob", giftId: "heart", price: 5, messageId: "m1" };

  async function post(body: unknown, options: { token?: string; failure?: Error } = {}) {
    calls = [];
    const app = express();
    app.use(express.json());
    registerGiftRoutes(app, {
      verify: async (token) => { if (token !== "valid") throw new Error("invalid"); return { uid: "alice" }; },
      send: async (input) => { calls.push(input); if (options.failure) throw options.failure; },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const token = options.token ?? "valid";
    return fetch(`http://127.0.0.1:${address.port}/api/gifts`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  }

  it("takes the sender from the token, not from the body", async () => {
    assert.equal((await post({ ...gift, senderUid: "mallory" })).status, 200);
    assert.deepEqual(calls, [{ senderUid: "alice", ...gift }]);
  });

  it("passes on the game room of a gift at the table", async () => {
    assert.equal((await post({ ...gift, roomId: "room1" })).status, 200);
    assert.deepEqual(calls, [{ senderUid: "alice", ...gift, roomId: "room1" }]);
  });

  for (const token of ["", "wrong"]) {
    it(`rejects ${token ? "an invalid" : "a missing"} token`, async () => {
      assert.equal((await post(gift, { token })).status, 401);
      assert.deepEqual(calls, []);
    });
  }

  for (const change of [{ recipientUid: "alice" }, { recipientUid: "a/b" }, { giftId: 1 }, { price: "5" }, { messageId: "" }, { roomId: 7 }]) {
    it(`rejects ${JSON.stringify(change)}`, async () => {
      assert.equal((await post({ ...gift, ...change })).status, 400);
      assert.deepEqual(calls, []);
    });
  }

  it("tells the app why a gift was refused", async () => {
    const response = await post(gift, { failure: new GiftError("insufficient_diamonds") });
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "insufficient_diamonds" });
  });
});

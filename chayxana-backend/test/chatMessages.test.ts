import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import express from "express";
import { afterEach, describe, it } from "mocha";
import { registerChatMessageRoutes } from "../src/routes/chatMessages.js";
import { ChatMessageNotFoundError } from "../src/services/chatMessageNotifications.js";

describe("chat message notification API", () => {
  const valid = { recipientUid: "bob", messageId: "message-1" };
  let server: Server | undefined;
  let calls: object[];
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
    registerChatMessageRoutes(app, {
      verify: async (token) => { if (token !== "valid") throw new Error("invalid"); return { uid: "alice" }; },
      notify: async (input) => { calls.push(input); if (options.failure) throw options.failure; },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const token = options.token ?? "valid";
    return fetch(`http://127.0.0.1:${address.port}/api/chats/messages/notify`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  }

  it("takes the sender from the token and ignores any text in the body", async () => {
    const response = await post({ ...valid, senderUid: "mallory", text: "fake" });
    assert.equal(response.status, 202);
    assert.deepEqual(calls, [{ senderUid: "alice", ...valid }]);
  });

  for (const token of ["", "wrong"]) {
    it(`rejects ${token ? "an invalid" : "a missing"} token`, async () => {
      assert.equal((await post(valid, { token })).status, 401);
      assert.deepEqual(calls, []);
    });
  }

  for (const change of [
    { recipientUid: undefined }, { recipientUid: "alice" }, { recipientUid: "a/b" },
    { messageId: undefined }, { messageId: "" }, { messageId: "a/b" }, { messageId: ".." }, { messageId: 7 },
  ]) {
    it(`rejects ${JSON.stringify(change)}`, async () => {
      assert.equal((await post({ ...valid, ...change })).status, 400);
      assert.deepEqual(calls, []);
    });
  }

  it("returns 404 for an unknown message", async () => {
    assert.equal((await post(valid, { failure: new ChatMessageNotFoundError() })).status, 404);
  });
});

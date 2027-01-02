import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import type { Server } from "node:http";
import { afterEach, beforeEach, describe, it } from "mocha";
import { registerPurchaseRoutes } from "../src/routes/purchases.js";
import { PurchaseError, type PurchaseResult } from "../src/services/purchases.js";

describe("POST /api/purchases/google-play", () => {
  let server: Server;
  let url: string;
  let asked: unknown[];
  let answer: () => Promise<PurchaseResult>;

  beforeEach(async () => {
    asked = [];
    answer = async () => ({ status: "granted", coins: 2_000, diamonds: 20 });
    const app = express();
    app.use(express.json());
    registerPurchaseRoutes(app, {
      verify: async (token) => {
        if (token !== "valid") throw new Error("Invalid");
        return { uid: "alice" };
      },
      redeem: async (input) => { asked.push(input); return answer(); },
    });
    server = app.listen(0);
    await once(server, "listening");
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/purchases/google-play`;
  });
  afterEach(async () => { server.close(); await once(server, "close"); });

  const post = (body: unknown, token = "valid") => fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const good = { productId: "diamonds_20", purchaseToken: "abc.DEF-1_2" };

  it("redeems for the signed-in player, whatever the body claims", async () => {
    const response = await post({ ...good, uid: "mallory", coins: 1e9 });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "granted", coins: 2_000, diamonds: 20 });
    assert.deepEqual(asked, [{ uid: "alice", ...good }]);
  });

  it("refuses strangers, unknown packs and broken tokens without asking Google", async () => {
    assert.equal((await post(good, "wrong")).status, 401);
    assert.equal((await fetch(url, { method: "POST" })).status, 401);
    for (const body of [
      {}, { ...good, productId: "diamonds_9999" }, { ...good, productId: "constructor" },
      { ...good, purchaseToken: "" }, { ...good, purchaseToken: "../x" }, { ...good, purchaseToken: 5 },
    ]) assert.equal((await post(body)).status, 400, JSON.stringify(body));
    assert.deepEqual(asked, []);
  });

  it("tells pending, refused and unreachable apart", async () => {
    answer = async () => ({ status: "pending" });
    assert.equal((await post(good)).status, 202);
    for (const reason of ["invalid", "other_account"] as const) {
      answer = async () => { throw new PurchaseError(reason); };
      const response = await post(good);
      assert.deepEqual([response.status, await response.json()], [409, { error: reason }]);
    }
    answer = async () => { throw new Error("Google Play purchase check failed with status 500"); };
    const response = await post(good);
    assert.deepEqual([response.status, await response.json()], [503, { error: "Could not check the purchase" }]);
  });
});

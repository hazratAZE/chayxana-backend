import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import type { Server } from "node:http";
import { afterEach, describe, it } from "mocha";
import { registerRewardedAdRoutes } from "../src/routes/rewardedAds.js";
import { AdRewardCooldownError } from "../src/services/rewardedAdRewards.js";

describe("development rewarded ad grant route", () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) {
      const closing = once(server, "close");
      server.close();
      await closing;
      server = undefined;
    }
  });

  it("is authenticated and uses the verified UID for a fixed 50 coin grant", async () => {
    const app = express();
    app.use(express.json());
    const received: Array<[string, string]> = [];
    registerRewardedAdRoutes(app, {
      enableDebugGrant: true,
      verify: async (token) => {
        assert.equal(token, "signed-token");
        return { uid: "verified-user" };
      },
      debugGrant: async (uid, requestId) => {
        received.push([uid, requestId]);
        return true;
      },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/rewards/ads/debug-grant?requestId=${"a".repeat(32)}`,
      {
        method: "POST",
        headers: {
          authorization: "Bearer signed-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ uid: "attacker-uid", coins: 999999 }),
      },
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { credited: true, coinsAwarded: 50 });
    assert.deepEqual(received, [["verified-user", "a".repeat(32)]]);
  });

  it("can disable the direct grant route explicitly in tests", async () => {
    const app = express();
    registerRewardedAdRoutes(app, { enableDebugGrant: false });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/rewards/ads/debug-grant?requestId=${"b".repeat(32)}`,
      { method: "POST" },
    );
    assert.equal(response.status, 404);
  });

  it("returns the authoritative cooldown when a debug reward is too early", async () => {
    const app = express();
    registerRewardedAdRoutes(app, {
      verify: async () => ({ uid: "verified-user" }),
      debugGrant: async () => {
        throw new AdRewardCooldownError({
          canClaim: false,
          nextAvailableAt: 1_900_000_000_000,
          remainingSeconds: 28_800,
        });
      },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/rewards/ads/debug-grant?requestId=${"d".repeat(32)}`,
      { method: "POST", headers: { authorization: "Bearer signed-token" } },
    );

    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), {
      canClaim: false,
      nextAvailableAt: 1_900_000_000_000,
      remainingSeconds: 28_800,
    });
  });

  it("registers the grant route without extra environment configuration", async () => {
    const app = express();
    registerRewardedAdRoutes(app);
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/rewards/ads/debug-grant?requestId=${"c".repeat(32)}`,
      { method: "POST" },
    );
    assert.equal(response.status, 401);
  });

});

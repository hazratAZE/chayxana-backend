import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import express from "express";
import { afterEach, describe, it } from "mocha";
import { registerWalletRoutes } from "../src/routes/wallet.js";
import {
  initializeWallet,
  type WalletDatabaseLike,
  type WalletTransactionLike,
} from "../src/services/wallet.js";

describe("wallet initialization", () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) {
      server.close();
      await once(server, "close");
      server = undefined;
    }
  });

  it("grants the 250 coin welcome bonus once and preserves existing balances", async () => {
    const bonusReference = {};
    let bonus: Record<string, unknown> | undefined;
    const reference = {
      collection: (name: string) => {
        assert.equal(name, "transactions");
        return { doc: () => bonusReference };
      },
    };
    let record: Record<string, unknown> | undefined;
    let creates = 0;
    const database: WalletDatabaseLike = {
      collection: (name) => {
        assert.equal(name, "wallets");
        return { doc: (uid) => {
          assert.equal(uid, "firebase-user");
          return reference;
        } };
      },
      async runTransaction<T>(updateFunction: (transaction: WalletTransactionLike) => Promise<T>): Promise<T> {
        const tx: WalletTransactionLike = {
          get: async (ref) => {
            assert.equal(ref, reference);
            return { exists: record != null };
          },
          create: (ref, data) => {
            if (ref === bonusReference) {
              assert.equal(bonus, undefined);
              bonus = data;
              return;
            }
            assert.equal(ref, reference);
            assert.equal(record, undefined);
            record = data;
            creates++;
          },
        };
        return updateFunction(tx);
      },
    };
    const stamp = { serverTime: true };

    assert.deepEqual(
      await initializeWallet("firebase-user", database, () => stamp),
      { created: true },
    );
    assert.equal(record?.coins, 250);
    assert.deepEqual(bonus, {
      type: "credit",
      currency: "coins",
      amount: 250,
      reason: "welcome_bonus",
      createdAt: stamp,
    });
    assert.equal(record?.diamonds, 0);
    assert.equal(record?.createdAt, stamp);
    assert.equal(record?.updatedAt, stamp);

    record = { ...record!, coins: 74, diamonds: 9 };
    assert.deepEqual(
      await initializeWallet("firebase-user", database, () => stamp),
      { created: false },
    );
    assert.equal(creates, 1);
    assert.equal(record.coins, 74);
    assert.equal(record.diamonds, 9);
  });

  it("verifies bearer token and ignores a client supplied UID", async () => {
    const app = express();
    app.use(express.json());
    let initializedUid: string | undefined;
    registerWalletRoutes(app, {
      verify: async (token) => {
        assert.equal(token, "signed-token");
        return { uid: "verified-uid" };
      },
      initialize: async (uid) => {
        initializedUid = uid;
        return { created: true };
      },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/wallet/initialize`, {
      method: "POST",
      headers: {
        authorization: "Bearer signed-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({ uid: "attacker-chosen-uid" }),
    });

    assert.equal(response.status, 200);
    assert.equal(initializedUid, "verified-uid");
    assert.deepEqual(await response.json(), { ok: true, created: true });
  });

  it("rejects missing or invalid bearer tokens without initializing", async () => {
    const app = express();
    let initialized = false;
    registerWalletRoutes(app, {
      verify: async () => { throw new Error("invalid token"); },
      initialize: async () => {
        initialized = true;
        return { created: false };
      },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");

    const missing = await fetch(`http://127.0.0.1:${address.port}/api/wallet/initialize`, { method: "POST" });
    assert.equal(missing.status, 401);
    const invalid = await fetch(`http://127.0.0.1:${address.port}/api/wallet/initialize`, {
      method: "POST",
      headers: { authorization: "Bearer bad-token" },
    });
    assert.equal(invalid.status, 401);
    assert.equal(initialized, false);
  });
});

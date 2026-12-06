import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import express from "express";
import { describe, it, afterEach } from "mocha";
import { Timestamp } from "firebase-admin/firestore";
import { registerDailyRewardRoutes } from "../src/routes/dailyRewards.js";
import {
  claimDailyReward,
  DailyRewardCooldownError,
  getDailyRewardStatus,
  type DailyRewardDatabaseLike,
  type DailyRewardReferenceLike,
  type DailyRewardSnapshotLike,
  type DailyRewardTransactionLike,
} from "../src/services/dailyRewards.js";

class MemoryDatabase implements DailyRewardDatabaseLike {
  readonly records = new Map<string, Record<string, unknown>>();
  private serial: Promise<void> = Promise.resolve();
  private nextId = 0;

  collection(name: string): { doc(id: string): DailyRewardReferenceLike } {
    return { doc: (id) => this.reference(name + "/" + id) };
  }

  private reference(path: string): DailyRewardReferenceLike {
    return {
      path,
      collection: (name: string) => ({
        doc: (id?: string) =>
          this.reference(path + "/" + name + "/" + (id ?? "auto-" + ++this.nextId)),
      }),
    } as DailyRewardReferenceLike;
  }

  async runTransaction<T>(
    callback: (transaction: DailyRewardTransactionLike) => Promise<T>,
  ): Promise<T> {
    let release!: () => void;
    const previous = this.serial;
    this.serial = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const writes: Array<() => void> = [];
    const transaction: DailyRewardTransactionLike = {
      get: async (reference) => {
        const path = (reference as unknown as { path: string }).path;
        const data = this.records.get(path);
        return {
          exists: data !== undefined,
          data: () => data ? { ...data } : undefined,
        } as DailyRewardSnapshotLike;
      },
      update: (reference, data) => writes.push(() => {
        const path = (reference as unknown as { path: string }).path;
        const existing = this.records.get(path);
        if (!existing) throw new Error("missing document");
        this.records.set(path, { ...existing, ...data });
      }),
      create: (reference, data) => writes.push(() => {
        const path = (reference as unknown as { path: string }).path;
        if (this.records.has(path)) throw new Error("already exists");
        this.records.set(path, { ...data });
      }),
    };
    try {
      const result = await callback(transaction);
      writes.forEach((write) => write());
      return result;
    } finally {
      release();
    }
  }
}

describe("daily rewards", () => {
  let server: Server | undefined;
  afterEach(async () => {
    if (server) {
      server.close();
      await once(server, "close");
      server = undefined;
    }
  });

  it("claims the first step atomically and preserves diamonds", async () => {
    const db = new MemoryDatabase();
    const path = "wallets/alice";
    db.records.set(path, {
      coins: 5, diamonds: 3,
      createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    const now = Date.UTC(2026, 0, 1);
    const stamp = { serverTimestamp: true };
    const result = await claimDailyReward("alice", db, () => stamp, () => now);
    assert.equal(result.coinsAwarded, 10);
    assert.equal(result.claimedStep, 1);
    assert.equal(db.records.get(path)?.coins, 15);
    assert.equal(db.records.get(path)?.diamonds, 3);
    assert.equal(db.records.get(path)?.dailyRewardIndex, 1);
    const history = [...db.records.entries()].find(([key]) =>
      key.startsWith(path + "/transactions/"))?.[1];
    assert.equal(history?.reason, "daily_reward");
    assert.equal(history?.amount, 10);
    assert.equal(history?.createdAt, stamp);
    assert.equal(
      (await getDailyRewardStatus("alice", db, () => now + 1000)).remainingSeconds,
      14399,
    );
  });

  it("enforces the four-hour cooldown and advances the reward sequence", async () => {
    const db = new MemoryDatabase();
    const start = Date.UTC(2026, 0, 1);
    db.records.set("wallets/alice", {
      coins: 10, diamonds: 0, dailyRewardIndex: 1,
      dailyRewardLastClaimAt: Timestamp.fromMillis(start),
    });
    await assert.rejects(
      claimDailyReward("alice", db, () => "stamp", () => start + 60_000),
      DailyRewardCooldownError,
    );
    const result = await claimDailyReward(
      "alice", db, () => "stamp", () => start + 4 * 60 * 60 * 1000,
    );
    assert.equal(result.coinsAwarded, 15);
    assert.equal(result.nextRewardStep, 3);
  });

  it("applies only one reward for simultaneous claims", async () => {
    const db = new MemoryDatabase();
    db.records.set("wallets/alice", { coins: 0, diamonds: 0 });
    const now = Date.UTC(2026, 0, 1);
    const results = await Promise.allSettled([
      claimDailyReward("alice", db, () => "stamp", () => now),
      claimDailyReward("alice", db, () => "stamp", () => now),
    ]);
    assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(db.records.get("wallets/alice")?.coins, 10);
  });

  it("authenticates API calls and takes UID only from verified token", async () => {
    const app = express();
    app.use(express.json());
    const received: string[] = [];
    registerDailyRewardRoutes(app, {
      verify: async (token) => {
        assert.equal(token, "signed-token");
        return { uid: "verified-user" };
      },
      status: async (uid) => {
        received.push(uid);
        return {
          canClaim: true, nextRewardStep: 1, rewardCoins: 10,
          nextAvailableAt: null, remainingSeconds: 0,
        };
      },
      claim: async (uid) => {
        received.push(uid);
        return {
          claimed: true, claimedStep: 1, coinsAwarded: 10,
          canClaim: false, nextRewardStep: 2, rewardCoins: 15,
          nextAvailableAt: "2026-01-01T04:00:00.000Z", remainingSeconds: 14400,
        };
      },
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const base = "http://127.0.0.1:" + address.port;
    const headers = { authorization: "Bearer signed-token", "content-type": "application/json" };
    const status = await fetch(base + "/api/rewards/daily/status", { headers });
    assert.equal(status.status, 200);
    const claim = await fetch(base + "/api/rewards/daily/claim", {
      method: "POST", headers, body: JSON.stringify({ uid: "attacker-uid" }),
    });
    assert.equal(claim.status, 200);
    assert.deepEqual(received, ["verified-user", "verified-user"]);
  });
});

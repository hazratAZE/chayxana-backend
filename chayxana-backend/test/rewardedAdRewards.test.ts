import assert from "node:assert/strict";
import { describe, it } from "mocha";
import {
  AD_REWARD_COOLDOWN_MS,
  AdRewardCooldownError,
  awardDebugAdReward,
} from "../src/services/rewardedAdRewards.js";

class MemoryDatabase {
  readonly documents = new Map<string, Record<string, unknown>>();
  private tail: Promise<unknown> = Promise.resolve();

  collection(name: string) {
    return { doc: (id: string) => this.reference(`${name}/${id}`) };
  }

  private reference(path: string) {
    return {
      path,
      collection: (name: string) => ({
        doc: (id: string) => this.reference(`${path}/${name}/${id}`),
      }),
    };
  }

  runTransaction<T>(update: (transaction: any) => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      const writes: Array<() => void> = [];
      const transaction = {
        get: async (reference: { path: string }) => {
          const data = this.documents.get(reference.path);
          return { exists: data !== undefined, data: () => data };
        },
        update: (reference: { path: string }, data: Record<string, unknown>) => {
          writes.push(() => this.documents.set(reference.path, {
            ...this.documents.get(reference.path),
            ...data,
          }));
        },
        create: (reference: { path: string }, data: Record<string, unknown>) => {
          writes.push(() => this.documents.set(reference.path, data));
        },
      };
      const value = await update(transaction);
      writes.forEach((write) => write());
      return value;
    });
    this.tail = result.catch(() => undefined);
    return result;
  }
}

describe("development rewarded ad grant", () => {
  it("adds 50 coins once for a repeated request ID and preserves diamonds", async () => {
    const database = new MemoryDatabase();
    database.documents.set("wallets/alice", { coins: 25, diamonds: 7 });

    const results = await Promise.all([
      awardDebugAdReward("alice", "a".repeat(32), database as never),
      awardDebugAdReward("alice", "a".repeat(32), database as never),
    ]);

    assert.deepEqual(results.sort(), [false, true]);
    assert.equal(database.documents.get("wallets/alice")?.coins, 75);
    assert.equal(database.documents.get("wallets/alice")?.diamonds, 7);
    const rewardEntries = [...database.documents.entries()].filter(([key]) =>
      key.includes("debug-ad-"),
    );
    assert.equal(rewardEntries.length, 1);
    assert.equal(rewardEntries[0]?.[1].reason, "debug_rewarded_ad");
  });

  it("allows only one reward per eight-hour server-time window", async () => {
    const database = new MemoryDatabase();
    database.documents.set("wallets/alice", { coins: 25, diamonds: 7 });
    let now = 1_800_000_000_000;
    const serverTimestamp = () => {
      const stampedAt = now;
      return { toMillis: () => stampedAt };
    };

    assert.equal(await awardDebugAdReward(
      "alice", "1".repeat(32), database as never, () => now, serverTimestamp,
    ), true);
    await assert.rejects(
      awardDebugAdReward(
        "alice", "2".repeat(32), database as never, () => now, serverTimestamp,
      ),
      (error: unknown) => error instanceof AdRewardCooldownError &&
        error.availability.remainingSeconds === 8 * 60 * 60,
    );
    assert.equal(database.documents.get("wallets/alice")?.coins, 75);
    assert.equal(database.documents.get("wallets/alice")?.diamonds, 7);

    now += AD_REWARD_COOLDOWN_MS;
    assert.equal(await awardDebugAdReward(
      "alice", "3".repeat(32), database as never, () => now, serverTimestamp,
    ), true);
    assert.equal(database.documents.get("wallets/alice")?.coins, 125);
  });
});

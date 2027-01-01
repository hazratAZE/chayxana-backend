import assert from "node:assert/strict";
import { describe, it } from "mocha";
import {
  levelFromStats,
  recordDomino365CompletedGame,
  type Domino365CompletedGame,
} from "../src/services/domino365Stats.js";

interface Snapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

class Reference {
  constructor(readonly path: string) {}
  collection(name: string): { doc(id: string): Reference } {
    return { doc: (id) => new Reference(`${this.path}/${name}/${id}`) };
  }
}

class MemoryFirestore {
  readonly documents = new Map<string, Record<string, unknown>>();
  private tail: Promise<void> = Promise.resolve();

  collection(name: string): { doc(id: string): Reference } {
    return { doc: (id) => new Reference(`${name}/${id}`) };
  }

  async runTransaction<T>(
    callback: (transaction: {
      get(reference: Reference): Promise<Snapshot>;
      create(reference: Reference, data: Record<string, unknown>): void;
      set(reference: Reference, data: Record<string, unknown>): void;
      update(reference: Reference, data: Record<string, unknown>): void;
    }) => Promise<T>,
  ): Promise<T> {
    let release!: () => void;
    const previous = this.tail;
    this.tail = new Promise<void>((resolve) => (release = resolve));
    await previous;
    const writes: Array<{
      kind: "create" | "set" | "update";
      reference: Reference;
      data: Record<string, unknown>;
    }> = [];
    try {
      const result = await callback({
        get: async (reference) => {
          assert.equal(writes.length, 0, "Firestore demands all reads before the first write");
          const data = this.documents.get(reference.path);
          return { exists: data !== undefined, data: () => data };
        },
        create: (reference, data) => writes.push({ kind: "create", reference, data }),
        set: (reference, data) => writes.push({ kind: "set", reference, data }),
        update: (reference, data) => writes.push({ kind: "update", reference, data }),
      });
      for (const write of writes) {
        if (write.kind === "create" && this.documents.has(write.reference.path)) {
          throw new Error(`Document already exists: ${write.reference.path}`);
        }
        const old = write.kind === "update" ? this.documents.get(write.reference.path) : {};
        if (!old) throw new Error(`Missing document: ${write.reference.path}`);
        this.documents.set(write.reference.path, { ...old, ...write.data });
      }
      return result;
    } finally {
      release();
    }
  }
}

function completedGame(gameId = "room-123"): Domino365CompletedGame {
  return {
    gameId,
    winnerTeamId: "A",
    scores: { A: 365, B: 290 },
    roundsPlayed: 7,
    participants: [
      { uid: "alice", teamId: "A" },
      { uid: "bob", teamId: "B" },
    ],
    realPlayersAtStart: 2,
  };
}

describe("Domino 365 profile statistics", () => {
  it("writes aggregate stats and a recent result for each real participant", async () => {
    const firestore = new MemoryFirestore();
    const result = await recordDomino365CompletedGame(
      completedGame(),
      firestore,
      () => new Date("2026-01-01T00:00:00.000Z"),
    );

    assert.deepEqual(result, {
      recorded: true,
      playersRecorded: 2,
      progress: [
        { uid: "alice", xpGained: 100, xp: 100, previousLevel: 1, level: 2, coinsAwarded: 0 },
        { uid: "bob", xpGained: 40, xp: 40, previousLevel: 1, level: 1, coinsAwarded: 0 },
      ],
    });
    assert.deepEqual(firestore.documents.get("domino365Stats/alice"), {
      uid: "alice",
      gamesPlayed: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalRounds: 7,
      xp: 100,
      level: 2,
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    assert.equal(
      firestore.documents.get("domino365Stats/bob/matches/room-123")?.outcome,
      "loss",
    );
    assert.equal(
      firestore.documents.get("domino365Stats/alice/matches/room-123")?.teamScore,
      365,
    );
  });

  it("is idempotent when the same completed room is recorded more than once", async () => {
    const firestore = new MemoryFirestore();
    const game = completedGame();

    const results = await Promise.all([
      recordDomino365CompletedGame(game, firestore, () => "server-time"),
      recordDomino365CompletedGame(game, firestore, () => "server-time"),
    ]);

    assert.equal(results.filter((result) => result.recorded).length, 1);
    assert.equal(firestore.documents.get("domino365Stats/alice")?.gamesPlayed, 1);
    assert.equal(firestore.documents.get("domino365Stats/alice")?.wins, 1);
    assert.equal(firestore.documents.get("domino365Stats/alice")?.xp, 100);
    assert.deepEqual(results.map((result) => result.progress.length).sort(), [0, 2]);
    assert.equal(
      firestore.documents.get("domino365Stats/alice/matches/room-123")?.gameId,
      "room-123",
    );
  });

  it("starts earlier players with the XP of their past games, only once", async () => {
    const firestore = new MemoryFirestore();
    firestore.documents.set("domino365Stats/alice", {
      uid: "alice", gamesPlayed: 8, wins: 5, losses: 3, draws: 0, totalRounds: 40,
    });

    const first = await recordDomino365CompletedGame(completedGame("one"), firestore);
    // 5 * 100 + 3 * 40 = 620 is level 4; the win brings 720, level 5.
    assert.deepEqual(first.progress[0], {
      uid: "alice", xpGained: 100, xp: 720, previousLevel: 4, level: 5, coinsAwarded: 0,
    });
    const second = await recordDomino365CompletedGame(completedGame("two"), firestore);
    assert.equal(second.progress[0].xp, 820);
    assert.equal(firestore.documents.get("domino365Stats/alice")?.level, 5);
  });

  it("pays the reward of a new level once, together with the result", async () => {
    const firestore = new MemoryFirestore();
    firestore.documents.set("domino365Stats/alice", { xp: 2_650, wins: 40, losses: 0, draws: 0 });
    firestore.documents.set("wallets/alice", { coins: 30, diamonds: 7 });
    firestore.documents.set("wallets/bob", { coins: 5, diamonds: 0 });

    const results = await Promise.all([1, 2].map(() =>
      recordDomino365CompletedGame(completedGame(), firestore, () => "server-time")));

    const [alice, bob] = results.find((result) => result.recorded)!.progress;
    assert.deepEqual([alice.previousLevel, alice.level, alice.coinsAwarded], [9, 10, 250]);
    assert.equal(bob.coinsAwarded, 0);
    assert.deepEqual(firestore.documents.get("wallets/alice"), {
      coins: 280, diamonds: 7, updatedAt: "server-time",
    });
    assert.deepEqual(firestore.documents.get("wallets/bob"), { coins: 5, diamonds: 0 });
    assert.deepEqual(
      firestore.documents.get("wallets/alice/transactions/level-reward-room-123"),
      {
        type: "credit", currency: "coins", amount: 250,
        reason: "level_reward", level: 10, createdAt: "server-time",
      },
    );
  });

  it("knows the level of a player with and without counted XP", () => {
    assert.equal(levelFromStats(undefined), 1);
    assert.equal(levelFromStats({ wins: 5, losses: 3 }), 4);
    assert.equal(levelFromStats({ wins: 5, losses: 3, xp: 2_700 }), 10);
    assert.equal(levelFromStats({ xp: -4 }), 1);
  });

  it("pays nothing for the levels of past games", async () => {
    const firestore = new MemoryFirestore();
    firestore.documents.set("domino365Stats/alice", { wins: 20, losses: 10, draws: 0 });
    firestore.documents.set("wallets/alice", { coins: 30, diamonds: 0 });
    const { progress } = await recordDomino365CompletedGame(completedGame(), firestore);
    assert.deepEqual([progress[0].previousLevel, progress[0].level], [9, 9]);
    assert.equal(firestore.documents.get("wallets/alice")?.coins, 30);
  });

  it("still saves the game when the wallet is broken", async () => {
    const firestore = new MemoryFirestore();
    firestore.documents.set("wallets/alice", { coins: "many" });
    const { progress } = await recordDomino365CompletedGame(completedGame(), firestore);
    assert.deepEqual([progress[0].level, progress[0].coinsAwarded], [2, 0]);
    assert.equal(firestore.documents.get("domino365Stats/alice")?.xp, 100);
  });

  it("halves the XP against bots, but not after the others have left", async () => {
    const alone = { ...completedGame(), participants: [{ uid: "alice", teamId: "A" as const }] };

    const bots = await recordDomino365CompletedGame(
      { ...alone, realPlayersAtStart: 1 }, new MemoryFirestore(),
    );
    assert.equal(bots.progress[0].xpGained, 50);

    const firestore = new MemoryFirestore();
    const left = await recordDomino365CompletedGame({ ...alone, realPlayersAtStart: 3 }, firestore);
    assert.equal(left.progress[0].xpGained, 100);
    assert.equal(
      firestore.documents.get("domino365Stats/alice/matches/room-123")?.xpGained,
      100,
    );
    await assert.rejects(
      recordDomino365CompletedGame({ ...completedGame(), realPlayersAtStart: 1 }, firestore),
    );
  });

  it("counts every week on its own, in step with the total", async () => {
    const firestore = new MemoryFirestore();
    const play = (id: string, day: string) => recordDomino365CompletedGame(
      completedGame(id), firestore, () => "server-time", () => new Date(`${day}T12:00:00Z`),
    );
    await play("sunday", "2026-12-27");
    await play("monday", "2026-12-28");
    await play("friday", "2027-01-01");
    // The same game again counts nowhere.
    await play("friday", "2027-01-01");

    const weekly = (week: string, uid: string) =>
      firestore.documents.get(`domino365WeeklyStats/${week}/players/${uid}`);
    assert.equal(weekly("2026-12-21", "alice")?.wins, 1);
    assert.deepEqual(weekly("2026-12-28", "alice"), {
      uid: "alice", gamesPlayed: 2, wins: 2, losses: 0, draws: 0,
      totalRounds: 14, level: 3, updatedAt: "server-time",
    });
    assert.deepEqual(
      [weekly("2026-12-28", "bob")?.wins, weekly("2026-12-28", "bob")?.losses], [0, 2],
    );
    assert.equal(firestore.documents.get("domino365Stats/alice")?.wins, 3);
  });

  it("does not record a game without verified participants", async () => {
    const firestore = new MemoryFirestore();
    const game = { ...completedGame(), participants: [] };

    const result = await recordDomino365CompletedGame(game, firestore);

    assert.deepEqual(result, { recorded: false, playersRecorded: 0, progress: [] });
    assert.equal(firestore.documents.size, 0);
  });

  it("keeps Domino 101 out of the 365 counters but shares the level", async () => {
    const database = new MemoryFirestore();
    database.documents.set("domino365Stats/alice", { uid: "alice", gamesPlayed: 3, wins: 3, losses: 0, draws: 0, totalRounds: 9, xp: 300, level: 3 });
    const result = await recordDomino365CompletedGame(
      { ...completedGame("room-101"), game: "domino101", scores: { A: 104, B: 60 },
        participants: [{ uid: "alice", teamId: "A" }, { uid: "bob", teamId: "B" }], realPlayersAtStart: 2 },
      database as any, () => "now", () => new Date("2026-12-30T12:00:00Z"),
    );
    assert.equal(result.progress[0].xp, 400);
    const shared = database.documents.get("domino365Stats/alice")!;
    assert.deepEqual([shared.gamesPlayed, shared.wins, shared.xp], [3, 3, 400]);
    assert.equal(database.documents.get("domino365Stats/bob")!.gamesPlayed, 0);
    assert.equal(database.documents.get("domino101Stats/alice")!.wins, 1);
    assert.equal(database.documents.get("domino101Stats/bob")!.losses, 1);
    assert.ok(database.documents.has("domino101Stats/alice/matches/room-101"));
    assert.ok(database.documents.has("domino101GameResults/room-101"));
    assert.ok(![...database.documents.keys()].some((key) => key.startsWith("domino365WeeklyStats")));
    const weekly = database.documents.get("domino101WeeklyStats/2026-12-28/players/alice")!;
    assert.deepEqual([weekly.wins, weekly.gamesPlayed, weekly.level], [1, 1, shared.level]);
  });
});

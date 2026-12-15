import assert from "node:assert/strict";
import { describe, it } from "mocha";
import {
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
    }) => Promise<T>,
  ): Promise<T> {
    let release!: () => void;
    const previous = this.tail;
    this.tail = new Promise<void>((resolve) => (release = resolve));
    await previous;
    const writes: Array<{
      kind: "create" | "set";
      reference: Reference;
      data: Record<string, unknown>;
    }> = [];
    try {
      const result = await callback({
        get: async (reference) => {
          const data = this.documents.get(reference.path);
          return { exists: data !== undefined, data: () => data };
        },
        create: (reference, data) => writes.push({ kind: "create", reference, data }),
        set: (reference, data) => writes.push({ kind: "set", reference, data }),
      });
      for (const write of writes) {
        if (write.kind === "create" && this.documents.has(write.reference.path)) {
          throw new Error(`Document already exists: ${write.reference.path}`);
        }
        this.documents.set(write.reference.path, write.data);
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

    assert.deepEqual(result, { recorded: true, playersRecorded: 2 });
    assert.deepEqual(firestore.documents.get("domino365Stats/alice"), {
      uid: "alice",
      gamesPlayed: 1,
      wins: 1,
      losses: 0,
      draws: 0,
      totalRounds: 7,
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
    assert.equal(
      firestore.documents.get("domino365Stats/alice/matches/room-123")?.gameId,
      "room-123",
    );
  });

  it("does not record a game without verified participants", async () => {
    const firestore = new MemoryFirestore();
    const game = { ...completedGame(), participants: [] };

    const result = await recordDomino365CompletedGame(game, firestore);

    assert.deepEqual(result, { recorded: false, playersRecorded: 0 });
    assert.equal(firestore.documents.size, 0);
  });
});

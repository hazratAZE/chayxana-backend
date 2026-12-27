import assert from "node:assert/strict";
import express from "express";
import type { Server } from "node:http";
import {
  getDomino365Leaderboard,
  type LeaderboardCollectionRef,
  type LeaderboardDatabase,
  type LeaderboardDocRef,
  type LeaderboardDocSnapshot,
  type LeaderboardQuery,
} from "../src/services/domino365Leaderboard.js";
import { registerLeaderboardRoutes } from "../src/routes/leaderboard.js";

interface FakeDoc {
  id: string;
  data: Record<string, unknown>;
  subcollections?: Record<string, FakeDoc[]>;
}

function makeFakeDatabase(collections: Record<string, FakeDoc[]>): LeaderboardDatabase {
  function makeQuery(docs: FakeDoc[]): LeaderboardQuery {
    const filters: Array<(doc: FakeDoc) => boolean> = [];
    let orderField: string | null = null;
    let orderDir: "asc" | "desc" = "asc";
    let maxDocs = Number.POSITIVE_INFINITY;

    const query: LeaderboardQuery = {
      where(field, _op, value) {
        filters.push((doc) => {
          const v = doc.data[field];
          if (v instanceof Date && value instanceof Date) {
            return v.getTime() >= value.getTime();
          }
          if (typeof v === "number" && typeof value === "number") {
            return v >= value;
          }
          return false;
        });
        return query;
      },
      orderBy(field, direction = "asc") {
        orderField = field;
        orderDir = direction;
        return query;
      },
      limit(n) {
        maxDocs = n;
        return query;
      },
      async get() {
        let result = docs.filter((d) => filters.every((f) => f(d)));
        if (orderField) {
          const field = orderField;
          result = [...result].sort((a, b) => {
            const av = a.data[field];
            const bv = b.data[field];
            const an = av instanceof Date ? av.getTime() : typeof av === "number" ? av : 0;
            const bn = bv instanceof Date ? bv.getTime() : typeof bv === "number" ? bv : 0;
            return orderDir === "desc" ? bn - an : an - bn;
          });
        }
        result = result.slice(0, maxDocs);
        return {
          docs: result.map<LeaderboardDocSnapshot>((d) => ({
            id: d.id,
            exists: true,
            data: () => d.data,
          })),
        };
      },
    };
    return query;
  }

  function makeCollection(docs: FakeDoc[]): LeaderboardCollectionRef {
    const q = makeQuery(docs);
    return {
      ...q,
      doc(id: string): LeaderboardDocRef {
        const found = docs.find((d) => d.id === id);
        return {
          async get() {
            return {
              id,
              exists: found !== undefined,
              data: () => found?.data,
            };
          },
          collection(subName: string) {
            return makeCollection(found?.subcollections?.[subName] ?? []);
          },
        };
      },
    };
  }

  return {
    collection(name: string) {
      return makeCollection(collections[name] ?? []);
    },
  };
}

describe("Domino 365 leaderboard service", () => {
  const now = new Date("2026-12-25T12:00:00.000Z");
  const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
  const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);

  function sampleDb(): LeaderboardDatabase {
    return makeFakeDatabase({
      domino365Stats: [
        {
          id: "u1",
          data: { uid: "u1", gamesPlayed: 10, wins: 6, losses: 4, draws: 0, totalRounds: 30, updatedAt: tenDaysAgo },
          subcollections: {
            matches: [
              { id: "m1", data: { outcome: "win", roundsPlayed: 3, completedAt: tenDaysAgo } },
            ],
          },
        },
        {
          id: "u2",
          data: { uid: "u2", gamesPlayed: 8, wins: 8, losses: 0, draws: 0, totalRounds: 24, updatedAt: twoDaysAgo },
          subcollections: {
            matches: [
              { id: "m2", data: { outcome: "win", roundsPlayed: 4, completedAt: twoDaysAgo } },
              { id: "m3", data: { outcome: "loss", roundsPlayed: 3, completedAt: twoDaysAgo } },
              { id: "m4", data: { outcome: "win", roundsPlayed: 5, completedAt: tenDaysAgo } },
            ],
          },
        },
        {
          id: "u3",
          data: { uid: "u3", gamesPlayed: 4, wins: 2, losses: 2, draws: 0, totalRounds: 12, updatedAt: twoDaysAgo },
          subcollections: {
            matches: [
              { id: "m5", data: { outcome: "win", roundsPlayed: 2, completedAt: twoDaysAgo } },
              { id: "m6", data: { outcome: "win", roundsPlayed: 3, completedAt: twoDaysAgo } },
            ],
          },
        },
        {
          id: "u_empty",
          data: { uid: "u_empty", gamesPlayed: 0, wins: 0, losses: 0, draws: 0, totalRounds: 0, updatedAt: twoDaysAgo },
        },
      ],
      userDirectory: [
        {
          id: "u2",
          data: {
            uid: "u2",
            displayName: "Murad Quliyev",
            avatarType: "emoji" as const,
            avatarId: "🧔🏻",
            avatarUrl: null,
          },
        },
        {
          id: "u3",
          data: {
            uid: "u3",
            displayName: "Aysel Əliyeva",
            avatarType: "image",
            avatarId: "photo",
            avatarUrl: "https://example.com/aysel.png",
          },
        },
      ],
      users: [
        {
          id: "u1",
          data: {
            uid: "u1",
            displayName: "Kamal",
            avatarType: "emoji" as const,
            avatarId: "👨🏻",
            avatarUrl: null,
          },
        },
      ],
    });
  }

  it("ranks all_time entries by wins desc and enriches profiles", async () => {
    const result = await getDomino365Leaderboard(
      { period: "all_time", limit: 10, now },
      sampleDb(),
    );

    assert.equal(result.period, "all_time");
    assert.equal(result.entries.length, 3);
    assert.deepEqual(
      result.entries.map((e) => ({ rank: e.rank, uid: e.uid, name: e.displayName, wins: e.wins, winRate: e.winRate })),
      [
        { rank: 1, uid: "u2", name: "Murad Quliyev", wins: 8, winRate: 100 },
        { rank: 2, uid: "u1", name: "Kamal", wins: 6, winRate: 60 },
        { rank: 3, uid: "u3", name: "Aysel Əliyeva", wins: 2, winRate: 50 },
      ],
    );
    assert.equal(result.entries[2].avatarUrl, "https://example.com/aysel.png");
    // 8 wins are 800 XP.
    assert.equal(result.entries[0].level, 5);
  });

  it("aggregates weekly matches strictly within the last 7 days", async () => {
    const result = await getDomino365Leaderboard(
      { period: "weekly", limit: 10, now },
      sampleDb(),
    );

    assert.equal(result.period, "weekly");
    assert.equal(result.entries.length, 2);
    // The level belongs to all games, not only to those of the week.
    assert.equal(result.entries[1].level, 5);
    assert.deepEqual(
      result.entries.map((e) => ({ rank: e.rank, uid: e.uid, wins: e.wins, gamesPlayed: e.gamesPlayed })),
      [
        { rank: 1, uid: "u3", wins: 2, gamesPlayed: 2 },
        { rank: 2, uid: "u2", wins: 1, gamesPlayed: 2 },
      ],
    );
  });

  it("clamps limit and skips players with zero games", async () => {
    const result = await getDomino365Leaderboard(
      { period: "all_time", limit: 1, now },
      sampleDb(),
    );
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0].uid, "u2");
  });
});

describe("GET /api/leaderboard/domino365 route", () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    const app = express();
    registerLeaderboardRoutes(app, {
      verify: async (token) => {
        if (token === "valid-token") return { uid: "u1" };
        throw new Error("Invalid");
      },
      fetchDomino365: async ({ period, limit }) => ({
        period,
        updatedAt: "2026-12-25T12:00:00.000Z",
        entries: [
          {
            rank: 1,
            uid: "u1",
            displayName: "Murad",
            avatarType: "emoji" as const,
            avatarId: "🎲",
            avatarUrl: null,
            wins: 5,
            losses: 1,
            draws: 0,
            gamesPlayed: 6,
            winRate: 83, level: 4,
          },
        ].slice(0, limit),
      }),
    });
    server = app.listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("No server address");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("returns 401 without Authorization header", async () => {
    const res = await fetch(`${baseUrl}/api/leaderboard/domino365`);
    assert.equal(res.status, 401);
  });

  it("returns 400 for invalid period or limit", async () => {
    const badPeriod = await fetch(`${baseUrl}/api/leaderboard/domino365?period=yearly`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(badPeriod.status, 400);

    const badLimit = await fetch(`${baseUrl}/api/leaderboard/domino365?limit=999`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(badLimit.status, 400);
  });

  it("returns 200 with real leaderboard payload for valid request", async () => {
    const res = await fetch(`${baseUrl}/api/leaderboard/domino365?period=all_time&limit=10`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { period: string; entries: Array<{ uid: string; wins: number }> };
    assert.equal(body.period, "all_time");
    assert.equal(body.entries.length, 1);
    assert.equal(body.entries[0].uid, "u1");
    assert.equal(body.entries[0].wins, 5);
  });
});

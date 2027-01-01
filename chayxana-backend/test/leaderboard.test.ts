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
import { getGiftLeaderboard } from "../src/services/giftLeaderboard.js";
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
      where(field, op, value) {
        filters.push((doc) => {
          const v = doc.data[field];
          if (v instanceof Date && value instanceof Date) {
            return v.getTime() >= value.getTime();
          }
          if (typeof v === "number" && typeof value === "number") {
            return op === ">" ? v > value : v >= value;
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
      count() {
        return {
          get: async () => {
            const count = docs.filter((d) => filters.every((f) => f(d))).length;
            return { data: () => ({ count }) };
          },
        };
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

  it("ranks a week by its own counters, starting again on Monday", async () => {
    const week = (players: Array<[string, number, number]>) =>
      players.map(([uid, wins, losses]) => ({
        id: uid,
        data: { uid, wins, losses, draws: 0, gamesPlayed: wins + losses, totalRounds: 1, level: 7 },
      }));
    const database = makeFakeDatabase({
      domino365WeeklyStats: [
        { id: "2026-12-14", data: {}, subcollections: { players: week([["u1", 9, 0]]) } },
        { id: "2026-12-21", data: {}, subcollections: { players: week([["u2", 1, 1], ["u3", 2, 0]]) } },
      ],
    });
    // now is the Friday of the second week.
    const result = await getDomino365Leaderboard({ period: "weekly", limit: 10, now }, database);
    assert.equal(result.period, "weekly");
    assert.deepEqual(
      result.entries.map((e) => [e.rank, e.uid, e.wins, e.gamesPlayed, e.winRate, e.level]),
      [[1, "u3", 2, 2, 100, 7], [2, "u2", 1, 2, 50, 7]],
    );
    const monday = await getDomino365Leaderboard(
      { period: "weekly", now: new Date("2026-12-28T08:00:00Z"), uid: "u3" }, database,
    );
    assert.deepEqual([monday.entries, monday.me], [[], undefined]);
    assert.deepEqual(monday.rewards, { coins: [1_000, 500, 250], minWins: 5 });
    const allTime = await getDomino365Leaderboard({ period: "all_time", now }, database);
    assert.equal(allTime.rewards, undefined);
  });

  /** Player n of 130 has n wins, so p130 leads and p1 comes last. */
  const crowd = () => {
    const players = Array.from({ length: 130 }, (_, index) => ({
      id: `p${index + 1}`,
      data: { gamesPlayed: 200, wins: index + 1, losses: 0, draws: 0, totalRounds: 1, level: 9 },
    }));
    return makeFakeDatabase({
      domino365Stats: players,
      domino365WeeklyStats: [{ id: "2026-12-21", data: {}, subcollections: { players } }],
      userDirectory: [{ id: "p5", data: { displayName: "Leyla" } }],
    });
  };
  const ownPlace = async (uid: string | undefined, period: "all_time" | "weekly" = "all_time") =>
    (await getDomino365Leaderboard({ period, now, uid }, crowd())).me;

  it("tells players below the list their own place", async () => {
    assert.equal((await ownPlace("p110"))?.rank, 21);
    // Beyond the players that are read for the list.
    const last = await ownPlace("p5");
    assert.deepEqual(
      [last?.rank, last?.uid, last?.displayName, last?.wins, last?.level],
      [126, "p5", "Leyla", 5, 4],
    );
  });

  it("sees everybody of the week, however many have played", async () => {
    const { entries } = await getDomino365Leaderboard({ period: "weekly", now }, crowd());
    assert.deepEqual(entries.slice(0, 2).map((entry) => entry.uid), ["p130", "p129"]);
    assert.equal((await ownPlace("p110", "weekly"))?.rank, 21);
    assert.equal((await ownPlace("p5", "weekly"))?.rank, 126);
  });

  it("adds nobody who is on the list, has not played or did not ask", async () => {
    for (const uid of ["p130", "p111", "stranger", undefined]) {
      assert.equal(await ownPlace(uid), undefined, uid);
    }
    assert.equal(await ownPlace("stranger", "weekly"), undefined);
    const empty = await getDomino365Leaderboard(
      { period: "all_time", limit: 1, now, uid: "u_empty" }, sampleDb(),
    );
    assert.equal(empty.me, undefined);
  });

  it("puts players with equal wins below the list, not on a place within it", async () => {
    const equal = makeFakeDatabase({
      domino365Stats: Array.from({ length: 120 }, (_, index) => ({
        id: `e${index}`,
        data: { gamesPlayed: 1, wins: 0, losses: 1, draws: 0, totalRounds: 1, updatedAt: twoDaysAgo },
      })),
    });
    const { me } = await getDomino365Leaderboard({ period: "all_time", now, uid: "e119" }, equal);
    assert.equal(me?.rank, 101);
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

describe("Domino 101 leaderboard", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  const game = "domino101" as const;
  const won = (id: string, wins: number, more = {}) =>
    ({ id, data: { uid: id, wins, losses: 1, draws: 0, gamesPlayed: wins + 1, totalRounds: 9, ...more } });
  const database = () => makeFakeDatabase({
    domino365Stats: [won("only365", 50), won("a", 0, { gamesPlayed: 0, losses: 0, xp: 2700 })],
    domino101Stats: [won("a", 3), won("b", 7), won("c", 1)],
    domino365WeeklyStats: [{ id: "2026-12-28", data: {}, subcollections: { players: [won("only365", 9)] } }],
    domino101WeeklyStats: [{ id: "2026-12-28", data: {}, subcollections: { players: [won("a", 2, { level: 10 })] } }],
  });

  it("ranks its own games, with the level shared by all games", async () => {
    const { entries, me, rewards } = await getDomino365Leaderboard(
      { game, period: "all_time", limit: 2, now, uid: "c" }, database());
    assert.deepEqual(entries.map((entry) => [entry.uid, entry.wins]), [["b", 7], ["a", 3]]);
    assert.equal(entries[1].level, 10);
    assert.deepEqual([me?.uid, me?.rank], ["c", 3]);
    assert.equal(rewards, undefined);
  });

  it("has a week of its own with the same rewards", async () => {
    const result = await getDomino365Leaderboard({ game, period: "weekly", now }, database());
    assert.deepEqual(result.entries.map((entry) => [entry.uid, entry.level]), [["a", 10]]);
    assert.deepEqual(result.rewards, { coins: [1_000, 500, 250], minWins: 5 });
  });
});

describe("gift leaderboard service", () => {
  const database = () => makeFakeDatabase({
    receivedGifts: [
      { id: "sweet", data: { counts: { candy: 40 }, total: 40, value: 80 } },
      { id: "king", data: { counts: { crown: 1 }, total: 1, value: 500 } },
      { id: "twin", data: { counts: { cake: 4 }, total: 4, value: 80 } },
      { id: "poor", data: { counts: { candy: 1 }, total: 1, value: 2 } },
      { id: "older", data: { counts: { heart: 3 } } },
    ],
    domino365Stats: [{ id: "king", data: { gamesPlayed: 8, wins: 8, losses: 0, draws: 0 } }],
    userDirectory: [{ id: "king", data: { displayName: "Leyla", avatarType: "emoji", avatarId: "🦊" } }],
  });
  const ranked = (limit: number, uid: string) => getGiftLeaderboard({ limit, uid }, database());

  it("ranks by the value of the gifts, not by their number", async () => {
    const { entries, me } = await ranked(20, "poor");
    assert.deepEqual(
      entries.map((entry) => [entry.rank, entry.uid, entry.giftsValue, entry.giftsTotal]),
      [[1, "king", 500, 1], [2, "sweet", 80, 40], [3, "twin", 80, 4], [4, "poor", 2, 1]],
    );
    assert.deepEqual(
      [entries[0].displayName, entries[0].avatarId, entries[0].level], ["Leyla", "🦊", 5],
    );
    assert.equal(me, undefined);
  });

  it("tells players below the list their own place", async () => {
    assert.deepEqual([(await ranked(2, "poor")).me?.rank, (await ranked(2, "poor")).me?.giftsValue], [4, 2]);
    // As valuable as the last one on the list, but not on it.
    assert.equal((await ranked(2, "twin")).me?.rank, 3);
    assert.equal((await ranked(2, "stranger")).me, undefined);
  });
});

describe("GET /api/leaderboard/domino365 route", () => {
  let server: Server;
  let baseUrl: string;
  let askedFor: string | undefined;
  let askedGame: string | undefined;

  beforeEach(async () => {
    const app = express();
    registerLeaderboardRoutes(app, {
      fetchGifts: async ({ uid }) => ({
        entries: [{
          rank: 1, uid, displayName: "Murad", avatarType: "emoji" as const, avatarId: "🎲",
          avatarUrl: null, level: 4, giftsValue: 510, giftsTotal: 3,
        }],
      }),
      verify: async (token) => {
        if (token === "valid-token") return { uid: "u1" };
        throw new Error("Invalid");
      },
      fetchDomino365: async ({ game, period, limit, uid }) => (askedFor = uid, askedGame = game, {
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

  it("serves the gift ranking to signed-in players only", async () => {
    const get = (query: string, token: string) => fetch(`${baseUrl}/api/leaderboard/gifts${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal((await get("", "wrong")).status, 401);
    assert.equal((await get("?limit=999", "valid-token")).status, 400);
    const response = await get("?limit=20", "valid-token");
    assert.equal(response.status, 200);
    const { entries } = await response.json() as { entries: Array<{ uid: string; giftsValue: number }> };
    assert.deepEqual([entries[0].uid, entries[0].giftsValue], ["u1", 510]);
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
    // The place of the signed-in player, whoever the address may name.
    assert.equal(askedFor, "u1");
    assert.equal(askedGame, "domino365");

    const other = await fetch(`${baseUrl}/api/leaderboard/domino101`, {
      headers: { Authorization: "Bearer valid-token" },
    });
    assert.equal(other.status, 200);
    assert.equal(askedGame, "domino101");
    assert.equal((await fetch(`${baseUrl}/api/leaderboard/domino101`)).status, 401);
  });
});

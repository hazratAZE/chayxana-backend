import assert from "node:assert/strict";
import type { ColyseusTestServer } from "@colyseus/testing";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { BOT_AVATARS } from "../src/rooms/botAvatar.js";
import { setStakeLedger } from "../src/services/roomStakes.js";
import {
  getTestServer,
  readyUp,
  resetMockAuth,
  resetMockLedger,
  testBalances, testForfeits,
  testLevels,
} from "./testServer.js";

describe("Domino 365 room stakes", () => {
  let colyseus: ColyseusTestServer<any>;

  before(async () => {
    colyseus = await getTestServer();
    resetMockAuth();
  });
  beforeEach(async () => {
    await colyseus.cleanup();
    resetMockLedger();
  });
  after(async () => {
    await colyseus.cleanup();
    resetMockLedger();
  });

  async function waitFor(predicate: () => boolean): Promise<void> {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > 3000) throw new Error("Timed out");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  const join = (room: any, name: string) =>
    colyseus.sdk.joinById(room.roomId, { token: `mock-token-${name}` });

  it("charges the creator and every player who joins", async () => {
    testBalances.set("uid-owner", 250);
    testBalances.set("uid-guest", 300);
    const owner = await colyseus.sdk.create("domino365", {
      stake: 250,
      token: "mock-token-owner",
    });
    await join(owner, "guest");
    assert.equal(testBalances.get("uid-owner"), 0);
    assert.equal(testBalances.get("uid-guest"), 50);
  });

  it("rejects creating or joining without enough balance and takes nothing", async () => {
    testBalances.set("uid-poor", 249);
    await assert.rejects(
      () => colyseus.sdk.create("domino365", { stake: 250, token: "mock-token-poor" }),
      /INSUFFICIENT_BALANCE/,
    );
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 250 });
    await assert.rejects(() => join(room, "poor"), /INSUFFICIENT_BALANCE/);
    assert.equal(testBalances.get("uid-poor"), 249);
    assert.equal(room.state.players.length, 0);
  });

  it("refunds a player who leaves before the game starts", async () => {
    testBalances.set("uid-owner", 250);
    testBalances.set("uid-leaver", 250);
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    await join(room, "owner");
    const leaver = await join(room, "leaver");
    assert.equal(testBalances.get("uid-leaver"), 150);
    await leaver.leave();
    await waitFor(() => testBalances.get("uid-leaver") === 250);
    assert.equal(testBalances.get("uid-owner"), 150);
  });

  /** Four seats at stake 100; names beyond the given ones are bots. */
  async function startGame(names: string[]) {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    const clients: any[] = [];
    for (const name of names) {
      testBalances.set(`uid-${name}`, 100);
      clients.push(await join(room, name));
    }
    for (let i = names.length; i < 4; i++) (room as any).addOneAutoBot();
    readyUp(clients);
    await waitFor(() => room.state.status === "playing");
    return { room, clients };
  }

  /** Ends the match through the room's real result handling. */
  function finish(room: any, winner: "A" | "B") {
    room.stopTurnTimer();
    room.game.status = "finished";
    room.game.roundResult = {
      sessionEnded: true,
      sessionWinnerTeamId: winner,
      scores: { A: winner === "A" ? 365 : 0, B: winner === "B" ? 365 : 0 },
    };
    room.statsRecordingStarted = true;
    room.syncPublicState();
    room.broadcastRoundResultIfNeeded();
  }
  const balances = (...names: string[]) => names.map((name) => testBalances.get(`uid-${name}`));

  it("splits the pot between the two winners", async () => {
    const { room, clients } = await startGame(["a", "b", "c", "d"]);
    let prize: number | undefined;
    clients[1].onMessage("game_finished", (event: any) => { prize = event.prizePerPlayer; });
    finish(room, "A");
    await waitFor(() => prize !== undefined);
    assert.equal(prize, 200);
    assert.deepEqual(balances("a", "b", "c", "d"), [200, 0, 200, 0]);
    // Closed, so that a crash later on does not give them back.
    assert.deepEqual(testForfeits, ["uid-b", "uid-d"]);

    await Promise.all(clients.map((client) => client.leave()));
    assert.deepEqual(balances("a", "b", "c", "d"), [200, 0, 200, 0]);
  });

  it("shows everybody the levels, those of the bots included", async () => {
    testLevels.set("uid-a", 12);
    const { room, clients } = await startGame(["a"]);
    await waitFor(() => clients[0].state.players.length === 4 && clients[0].state.players[0].level === 12);
    for (const bot of [...clients[0].state.players].slice(1)) {
      assert.ok(bot.level >= 9 && bot.level <= 15, `level ${bot.level}`);
    }
    // Every bot has a picture of its own; those of players come from the profile.
    const avatars = [...clients[0].state.players].map((player: any) => player.avatar);
    assert.equal(avatars[0], "");
    assert.equal(new Set(avatars.slice(1)).size, 3);
    assert.ok(avatars.slice(1).every((avatar) => BOT_AVATARS.includes(avatar)));
  });

  it("a bot does not keep the level of the player it replaces", async () => {
    testLevels.set("uid-a", 5);
    testLevels.set("uid-b", 40);
    const { room, clients } = await startGame(["a", "b"]);
    await waitFor(() => room.state.players[1].level === 40);
    await clients[1].leave();
    await waitFor(() => room.state.players[1].isBot);
    assert.ok(room.state.players[1].level <= 8);
    assert.ok(BOT_AVATARS.includes(room.state.players[1].avatar));
  });

  it("sends every player only the own XP once the game is saved", async () => {
    const { room, clients } = await startGame(["a", "b"]);
    const received: any[][] = [[], []];
    clients.forEach((client, index) =>
      client.onMessage("player_progress", (event: any) => received[index].push(event)));
    let saved: any;
    (room as any).recordCompletedGame = async (game: any) => {
      saved = game;
      return {
        recorded: true,
        playersRecorded: 2,
        progress: [
          { uid: "uid-a", xpGained: 100, xp: 100, previousLevel: 1, level: 2, coinsAwarded: 50 },
          { uid: "uid-b", xpGained: 40, xp: 40, previousLevel: 1, level: 1, coinsAwarded: 0 },
        ],
      };
    };
    finish(room, "A");
    (room as any).statsRecordingStarted = false;
    await (room as any).persistCompletedGameStats();
    await waitFor(() => received.every((events) => events.length === 1));

    assert.equal(saved.realPlayersAtStart, 2);
    assert.deepEqual(saved.participants.map((player: any) => player.uid), ["uid-a", "uid-b"]);
    assert.deepEqual(received[0], [
      { xpGained: 100, xp: 100, previousLevel: 1, level: 2, coinsAwarded: 50 },
    ]);
    assert.deepEqual(received[1], [
      { xpGained: 40, xp: 40, previousLevel: 1, level: 1, coinsAwarded: 0 },
    ]);
  });

  it("counts bot stakes: a human with a bot partner still wins half of a full pot", async () => {
    const { room } = await startGame(["solo"]);
    finish(room, "A");
    await waitFor(() => testBalances.get("uid-solo") === 200);
  });

  it("pays nobody when bots win", async () => {
    const { room, clients } = await startGame(["solo"]);
    finish(room, "B");
    await clients[0].leave();
    assert.deepEqual(balances("solo"), [0]);
  });

  it("a bot takes over for a player who quits and only the partner is paid", async () => {
    const { room, clients } = await startGame(["a", "b", "c", "d"]);
    const internal = room as any;
    internal.stopTurnTimer();
    let event: any;
    clients[1].onMessage("player_replaced_by_bot", (message: any) => { event = message; });
    const seat = room.state.players[0];
    const { playerId, teamId } = seat;
    const hand = internal.game.players[0].hand;

    await clients[0].leave();
    await waitFor(() => event !== undefined);
    assert.equal(event.playerId, playerId);
    assert.equal(room.state.status, "playing");
    assert.equal(seat.isBot, true);
    assert.equal(seat.uid, "");
    assert.equal(seat.playerId, playerId);
    assert.equal(seat.teamId, teamId);
    assert.equal(internal.game.players[0].hand, hand);

    finish(room, "A");
    await waitFor(() => testBalances.get("uid-c") === 200);
    assert.deepEqual(balances("a", "b", "c", "d"), [0, 0, 200, 0]);
  });

  it("the bot plays at once when the player quits on their own turn", async () => {
    const previous = process.env.DOMINO365_BOT_MOVE_DELAY_MS;
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "10";
    try {
      const { room, clients } = await startGame(["a", "b", "c", "d"]);
      const current = room.state.players.findIndex(
        (player) => player.playerId === room.state.currentPlayerId,
      );
      const quitterId = room.state.players[current].playerId;
      let movedBy: string | undefined;
      clients[(current + 1) % 4].onMessage("move_played", (message: any) => {
        movedBy ??= message.playerId;
      });
      await clients[current].leave();
      await waitFor(() => movedBy !== undefined);
      assert.equal(movedBy, quitterId);
    } finally {
      if (previous === undefined) delete process.env.DOMINO365_BOT_MOVE_DELAY_MS;
      else process.env.DOMINO365_BOT_MOVE_DELAY_MS = previous;
    }
  });

  it("a player who never reconnects is replaced by a bot", async () => {
    const { room, clients } = await startGame(["a", "b", "c", "d"]);
    // Shortens the 30 second reconnection window.
    const allow = room.allowReconnection.bind(room);
    (room as any).allowReconnection = (client: any) => allow(client, 0.1);
    await clients[0].leave(false);
    await waitFor(() => room.state.players[0].isBot);
    assert.equal(testForfeits.length, 1);
    assert.equal(room.state.status, "playing");
  });

  it("the next round starts when the only unready player quits", async () => {
    const { room, clients } = await startGame(["a", "b", "c", "d"]);
    const internal = room as any;
    internal.stopTurnTimer();
    internal.game.status = "round_ended";
    internal.game.roundResult = { sessionEnded: false, scores: { A: 10, B: 5 } };
    internal.syncPublicState();
    readyUp(clients.slice(1));
    await waitFor(() => room.state.players.filter((player) => player.ready).length === 3);
    await clients[0].leave();
    await waitFor(() => room.state.roundNumber === 2);
    assert.equal(room.state.status, "playing");
  });

  it("closes the room once only bots are left", async () => {
    const { room, clients } = await startGame(["a", "b"]);
    await clients[0].leave();
    await waitFor(() => room.state.players[0].isBot);
    assert.equal(room.state.status, "playing");
    await clients[1].leave();
    await waitFor(() => {
      try { return !colyseus.getRoomById(room.roomId); } catch { return true; }
    });
    assert.deepEqual(balances("a", "b"), [0, 0]);
  });

  it("refunds everyone when the server shuts down mid-game", async () => {
    const { room } = await startGame(["a", "b", "c", "d"]);
    room.onBeforeShutdown();
    await waitFor(() => balances("a", "b", "c", "d").every((coins) => coins === 100));
  });

  it("does not charge the same user twice for parallel joins to one room", async () => {
    const charged: string[] = [];
    setStakeLedger({
      charge: async ({ uid }) => {
        charged.push(uid);
        await new Promise((resolve) => setTimeout(resolve, 100));
      },
      refund: async () => true,
      payPrize: async () => true, forfeit: async () => {},
    });
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    const results = await Promise.allSettled([join(room, "same"), join(room, "same")]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.deepEqual(charged, ["uid-same"]);
    assert.equal(room.state.players.length, 1);
  });

  it("refunds when the outcome of a charge is unknown", async () => {
    const refunded: string[] = [];
    setStakeLedger({
      charge: async () => { throw new Error("deadline exceeded"); },
      refund: async ({ uid }) => { refunded.push(uid); return true; },
      payPrize: async () => true, forfeit: async () => {},
    });
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    await assert.rejects(() => join(room, "unlucky"), /Stake could not be charged/);
    assert.deepEqual(refunded, ["uid-unlucky"]);
  });
});

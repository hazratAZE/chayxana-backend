import assert from "assert";
import { ColyseusTestServer } from "@colyseus/testing";
import appConfig from "../src/app.config.js";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { getTestServer, resetMockAuth, readyUp } from "./testServer.js";

const waitFor = async (condition: () => boolean, timeoutMs = 3000) => {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

type FakeTimer = { delay: number; callback: () => void; cleared: boolean; clear(): void };

function installFakeClock(room: any) {
  const clock = room.clock;
  const original = clock.setTimeout.bind(clock);
  const timers: FakeTimer[] = [];
  clock.setTimeout = (callback: () => void, delay: number) => {
    const timer: FakeTimer = {
      delay, callback, cleared: false,
      clear() { this.cleared = true; },
    };
    timers.push(timer);
    return timer;
  };
  return {
    timers,
    pending(delay: number) { return timers.filter((t) => !t.cleared && t.delay === delay); },
    async fire(timer: FakeTimer) {
      assert.strictEqual(timer.cleared, false);
      timer.clear();
      timer.callback();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    async invoke(timer: FakeTimer) {
      timer.callback();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    restore() { clock.setTimeout = original; },
  };
}

describe("Domino 365 automatic bot fill", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  let previousMoveDelay: string | undefined;
  const installedClocks: Array<{ restore(): void }> = [];

  before(async () => { colyseus = await getTestServer(); });
  beforeEach(() => {
    previousMoveDelay = process.env.DOMINO365_BOT_MOVE_DELAY_MS;
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "15";
  });
  afterEach(async () => {
    resetMockAuth();
    if (previousMoveDelay === undefined) delete process.env.DOMINO365_BOT_MOVE_DELAY_MS;
    else process.env.DOMINO365_BOT_MOVE_DELAY_MS = previousMoveDelay;
    installedClocks.splice(0).forEach((clock) => clock.restore());
    await colyseus.cleanup();
  });

  async function setup() {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
    const clock = installFakeClock(room);
    installedClocks.push(clock);
    return { room, clock };
  }

  async function fill(room: any, clock: ReturnType<typeof installFakeClock>, client: any) {
    readyUp([client]);
    while (room.state.players.length < 4) {
      const timer = clock.pending(5000)[0];
      assert.ok(timer, "one 5000 ms bot-fill timer should be pending");
      await clock.fire(timer);
    }
    await waitFor(() => room.state.status === "playing");
  }

  it("fills one bot per 5-second tick, never exceeds four, and starts once", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    let starts = 0;
    client.onMessage("game_started", () => starts++);
    assert.strictEqual(room.state.players.length, 1);
    assert.strictEqual(clock.pending(5000).length, 1);
    let lastFillTimer = clock.pending(5000)[0];

    for (const count of [2, 3, 4]) {
      lastFillTimer = clock.pending(5000)[0];
      await clock.fire(clock.pending(5000)[0]);
      assert.strictEqual(room.state.players.length, count);
      assert.ok(count <= 4);
      assert.strictEqual(room.state.players.filter((p) => p.isBot).length, count - 1);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(starts, 0, "bots alone must not start the game");
    readyUp([client]);
    await waitFor(() => starts === 1);
    const autoBots = room.state.players.filter((p) => p.isBot);
    for (const bot of autoBots) {
      assert.match(bot.name, /^\p{L}{2,20}$/u);
      assert.notStrictEqual(bot.name, "Player");
    }
    assert.strictEqual(new Set(autoBots.map((b) => b.name)).size, autoBots.length);
    assert.strictEqual(clock.pending(5000).length, 0);
    await clock.invoke(lastFillTimer);
    assert.strictEqual(room.state.players.length, 4);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(starts, 1);
    clock.restore();
    await client.leave();
  });

  it("rechecks occupancy when a real player joins during the 5-second interval", async () => {
    const { room, clock } = await setup();
    const first = await colyseus.connectTo(room, { name: "Human A" });
    await clock.fire(clock.pending(5000)[0]);
    assert.strictEqual(room.state.players.length, 2);

    const second = await colyseus.connectTo(room, { name: "Human B" });
    assert.strictEqual(room.state.players.length, 3);
    assert.strictEqual(room.state.players.filter((p) => p.isBot).length, 1);
    await clock.fire(clock.pending(5000)[0]);
    assert.strictEqual(room.state.players.length, 4);
    assert.strictEqual(room.state.players.filter((p) => p.isBot).length, 2);
    readyUp([first]);
    await waitFor(() => room.state.players[0].ready);
    assert.strictEqual(room.state.status, "waiting");
    readyUp([second]);
    await waitFor(() => room.state.status === "playing");
    clock.restore();
    await first.leave();
    await second.leave();
  });

  it("keeps bot player IDs unique when human departures reindex seats", async () => {
    const { room, clock } = await setup();
    const first = await colyseus.connectTo(room, { name: "Human A" });
    const second = await colyseus.connectTo(room, { name: "Human B" });
    await clock.fire(clock.pending(5000)[0]);
    await first.leave();
    await waitFor(() => room.state.players.length === 2);
    await clock.fire(clock.pending(5000)[0]);
    const playerIds = Array.from(room.state.players, (player) => player.playerId);
    assert.strictEqual(new Set(playerIds).size, playerIds.length);
    assert.strictEqual(room.state.players.filter((player) => player.isBot).length, 2);
    clock.restore();
    await second.leave();
  });

  it("bots play legal moves and pass when no legal move exists", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    await fill(room, clock, client);
    const internal = room as any;
    const bot = room.state.players.find((p) => p.isBot)!;
    internal.game.roundNumber = 2;
    let index = internal.game.players.findIndex((p: any) => p.playerId === bot.playerId);
    internal.game.currentPlayerIndex = index;
    internal.startTurnTimer();
    await clock.fire(clock.pending(15)[0]);
    await waitFor(() => room.state.boardTiles.length === 1);

    const nextBot = room.state.players.find((p) => p.isBot)!;
    index = internal.game.players.findIndex((p: any) => p.playerId === nextBot.playerId);
    internal.game.currentPlayerIndex = index;
    internal.game.board = {
      tiles: [{ tile: { id: "6-6", left: 6, right: 6 } }],
      openEnds: [
        { id: "left", value: 6, sourceTileId: "6-6", countsForSpinnerActivation: true },
        { id: "right", value: 6, sourceTileId: "6-6", countsForSpinnerActivation: true },
      ],
      spinner: null,
      doubleCandidate: null,
    };
    internal.game.consecutivePasses = 0;
    internal.game.players[index].hand = [{ id: "0-0", left: 0, right: 0 }];
    // The next player can answer; otherwise that pass would be counted as well.
    internal.game.players[(index + 1) % 4].hand = [{ id: "5-6", left: 5, right: 6 }];
    // Without a fitting tile the bot passes at once, with no thinking time.
    internal.startTurnTimer();
    assert.strictEqual(room.state.consecutivePasses, 1);
    assert.notStrictEqual(room.state.currentPlayerId, nextBot.playerId);
    clock.restore();
    await client.leave();
  });

  const onlyBots = (room: any) => room.state.players.length > 0 &&
    room.state.players.every((player: any) => player.isBot);
  const isOpen = (room: any) => {
    try { return Boolean(colyseus.getRoomById(room.roomId)); } catch { return false; }
  };

  it("after the last human leaves, bots fill the room and it closes", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    await clock.fire(clock.pending(5000)[0]);
    await client.leave();
    await waitFor(() => onlyBots(room));

    for (const count of [2, 3]) {
      await clock.fire(clock.pending(5000)[0]);
      assert.strictEqual(room.state.players.length, count);
      assert.strictEqual(isOpen(room), true);
    }
    await clock.fire(clock.pending(5000)[0]);
    await waitFor(() => !isOpen(room));
    assert.strictEqual((room as any).game, null);
    clock.restore();
  });

  it("closes a full room soon after its only human leaves", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    while (room.state.players.length < 4) await clock.fire(clock.pending(5000)[0]);
    await client.leave();
    await waitFor(() => onlyBots(room));
    await clock.fire(clock.pending(5000)[0]);
    await waitFor(() => !isOpen(room));
    clock.restore();
  });

  it("a human who joins while the bots are filling plays a normal game", async () => {
    const { room, clock } = await setup();
    const first = await colyseus.connectTo(room, { name: "Human A" });
    await clock.fire(clock.pending(5000)[0]);
    await first.leave();
    await waitFor(() => onlyBots(room));
    await clock.fire(clock.pending(5000)[0]);

    const second = await colyseus.connectTo(room, { name: "Human B" });
    await fill(room, clock, second);
    assert.strictEqual(isOpen(room), true);
    clock.restore();
    await second.leave();
  });

  it("a dropped human keeps the seat while reconnecting", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    const token = client.reconnectionToken;
    await client.leave(false);
    await waitFor(() => room.state.players[0].connected === false);
    while (room.state.players.length < 4) await clock.fire(clock.pending(5000)[0]);
    assert.strictEqual(isOpen(room), true);
    const reconnected = await colyseus.sdk.reconnect(token);
    await waitFor(() => room.state.players[0].connected === true);
    clock.restore();
    await reconnected.leave();
  });

  it("an unanswered invite does not keep an abandoned room open", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human", token: "mock-token-owner" });
    await clock.fire(clock.pending(5000)[0]);
    (room as any).holdSeatForInvite("uid-owner", "uid-friend");
    await client.leave();
    await waitFor(() => onlyBots(room));
    assert.strictEqual((room as any).heldInvites.size, 0);
    assert.strictEqual(clock.pending(5000).length, 1);
    clock.restore();
  });

  it("counts only the real players of a game filled up with bots", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    await fill(room, clock, client);
    assert.strictEqual((room as any).realPlayersAtStart, 1);
    clock.restore();
    await client.leave();
  });

  it("clears pending fill and bot-turn timers on disposal", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    await fill(room, clock, client);
    const internal = room as any;
    const bot = room.state.players.find((p) => p.isBot)!;
    internal.game.currentPlayerIndex = internal.game.players.findIndex((p: any) => p.playerId === bot.playerId);
    // In the first round only the holder of 2-3 may start; later anybody can.
    internal.game.roundNumber = 2;
    internal.startTurnTimer();
    const botTurn = clock.pending(15)[0];
    assert.ok(botTurn);
    (room as any).onDispose();
    assert.strictEqual(clock.timers.every((timer) => timer.cleared), true);
    clock.restore();
    await client.leave();
  });
});

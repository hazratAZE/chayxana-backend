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
      assert.match(bot.name, /^Player [0-9a-z]{8}$/);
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
    internal.game.players[index].hand = [{ id: "0-0", left: 0, right: 0 }];
    internal.startTurnTimer();
    await clock.fire(clock.pending(15)[0]);
    await waitFor(() => room.state.consecutivePasses === 1);
    clock.restore();
    await client.leave();
  });

  it("stops filling when the last human leaves and restarts when a human joins later", async () => {
    const { room, clock } = await setup();
    const first = await colyseus.connectTo(room, { name: "Human A" });
    const second = await colyseus.connectTo(room, { name: "Human B" });
    const firstTimer = clock.pending(5000)[0];
    assert.ok(firstTimer);
    await first.leave();
    await waitFor(() => room.state.players.length === 1);
    assert.strictEqual(firstTimer.cleared, false);
    await clock.fire(firstTimer);
    assert.strictEqual(room.state.players.length, 2);

    const nextTimer = clock.pending(5000)[0];
    assert.ok(nextTimer);
    await second.leave();
    await waitFor(() => !room.state.players.some((player) => !player.isBot));
    assert.strictEqual(nextTimer.cleared, true);
    assert.strictEqual(clock.pending(5000).length, 0);
    const graceTimer = clock.pending(120_000)[0];
    assert.ok(graceTimer, "a two-minute cleanup timer should start for a bot-only waiting room");

    const later = await colyseus.connectTo(room, { name: "Human C" });
    assert.strictEqual(graceTimer.cleared, true);
    assert.strictEqual(clock.pending(5000).length, 1);
    await clock.fire(clock.pending(5000)[0]);
    assert.strictEqual(room.state.players.length, 3);
    await clock.invoke(graceTimer);
    assert.strictEqual((room as any).isDisposed, false);
    clock.restore();
    await later.leave();
  });

  it("disconnects an empty bot waiting room after the two-minute grace period", async () => {
    const { room, clock } = await setup();
    const first = await colyseus.connectTo(room, { name: "Human A" });
    const second = await colyseus.connectTo(room, { name: "Human B" });
    await clock.fire(clock.pending(5000)[0]);
    await first.leave();
    await waitFor(() => room.state.players.length === 2);
    await clock.fire(clock.pending(5000)[0]);
    await second.leave();
    await waitFor(() => !room.state.players.some((player) => !player.isBot));

    const graceTimer = clock.pending(120_000)[0];
    assert.ok(graceTimer);
    let disposed = false;
    const internal = room as any;
    const originalOnDispose = internal.onDispose.bind(room);
    internal.onDispose = () => {
      disposed = true;
      originalOnDispose();
    };

    await clock.fire(graceTimer);
    await waitFor(() => disposed);
    assert.strictEqual(room.state.status, "waiting");
    clock.restore();
  });

  it("cancels grace cleanup if a later player returns and the game starts", async () => {
    const { room, clock } = await setup();
    const first = await colyseus.connectTo(room, { name: "Human A" });
    await clock.fire(clock.pending(5000)[0]);
    await first.leave();
    await waitFor(() => !room.state.players.some((player) => !player.isBot));

    const graceTimer = clock.pending(120_000)[0];
    assert.ok(graceTimer);
    const returning = await colyseus.connectTo(room, { name: "Human B" });
    assert.strictEqual(graceTimer.cleared, true);

    readyUp([returning]);
    await waitFor(() => room.state.players.every((player) => player.ready));
    while (room.state.status === "waiting") {
      const fillTimer = clock.pending(5000)[0];
      assert.ok(fillTimer);
      await clock.fire(fillTimer);
    }
    assert.strictEqual(room.state.status, "playing");
    assert.strictEqual(clock.pending(120_000).length, 0);
    await clock.invoke(graceTimer);
    assert.strictEqual((room as any).isDisposed, false);
    clock.restore();
    await returning.leave();
  });

  it("does not start grace cleanup while the 30-second reconnect is pending", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    const token = client.reconnectionToken;
    await clock.fire(clock.pending(5000)[0]);
    await client.leave(false);
    await waitFor(() => room.state.players[0].connected === false);
    assert.strictEqual(clock.pending(120_000).length, 0);

    const reconnected = await colyseus.sdk.reconnect(token);
    await waitFor(() => room.state.players[0].connected === true);
    assert.strictEqual(clock.pending(120_000).length, 0);
    await reconnected.leave();
    await waitFor(() => !room.state.players.some((player) => !player.isBot));
    assert.strictEqual(clock.pending(120_000).length, 1);
    clock.restore();
  });

  it("clears the grace cleanup timer during room disposal", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    await clock.fire(clock.pending(5000)[0]);
    await client.leave();
    await waitFor(() => !room.state.players.some((player) => !player.isBot));
    const graceTimer = clock.pending(120_000)[0];
    assert.ok(graceTimer);
    (room as any).onDispose();
    assert.strictEqual(graceTimer.cleared, true);
    clock.restore();
  });
  it("clears pending fill and bot-turn timers on disposal", async () => {
    const { room, clock } = await setup();
    const client = await colyseus.connectTo(room, { name: "Human" });
    await fill(room, clock, client);
    const internal = room as any;
    const bot = room.state.players.find((p) => p.isBot)!;
    internal.game.currentPlayerIndex = internal.game.players.findIndex((p: any) => p.playerId === bot.playerId);
    internal.startTurnTimer();
    const botTurn = clock.pending(15)[0];
    assert.ok(botTurn);
    (room as any).onDispose();
    assert.strictEqual(clock.timers.every((timer) => timer.cleared), true);
    clock.restore();
    await client.leave();
  });
});

import assert from "assert";
import { ColyseusTestServer } from "@colyseus/testing";
import appConfig, {
  areDevToolsEnabled,
  createAppConfig,
  isDomino365BotsDisabled,
} from "../src/app.config.js";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { getTestServer, resetMockAuth } from "./testServer.js";

const waitFor = async (condition: () => boolean, timeoutMs = 3000) => {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

describe("Domino 365 bot room", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  let oldBotDelay: string | undefined;

  before(async () => { colyseus = await getTestServer(); });
  beforeEach(() => {
    oldBotDelay = process.env.DOMINO365_BOT_MOVE_DELAY_MS;
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "15";
  });
  afterEach(async () => {
    resetMockAuth();
    if (oldBotDelay === undefined) delete process.env.DOMINO365_BOT_MOVE_DELAY_MS;
    else process.env.DOMINO365_BOT_MOVE_DELAY_MS = oldBotDelay;
    await colyseus.cleanup();
  });

  async function createBotGame() {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365-bots", {});
    const first = await colyseus.connectTo(room, { name: "Human A" });
    const second = await colyseus.connectTo(room, { name: "Human B" });
    await waitFor(() => room.state.status === "playing");
    return { room, clients: [first, second] };
  }

  it("registers the bot room by default and supports an emergency disable", () => {
    const previous = process.env.DISABLE_DOMINO365_BOTS;
    try {
      delete process.env.DISABLE_DOMINO365_BOTS;
      assert.strictEqual(isDomino365BotsDisabled({}), false);
      const byDefault = createAppConfig() as any;
      assert.strictEqual(Object.hasOwn(byDefault["~rooms"], "domino365-bots"), true);

      process.env.DISABLE_DOMINO365_BOTS = "true";
      assert.strictEqual(isDomino365BotsDisabled(), true);
      const emergencyDisabled = createAppConfig() as any;
      assert.strictEqual(Object.hasOwn(emergencyDisabled["~rooms"], "domino365-bots"), false);

      const explicitlyEnabled = createAppConfig(true) as any;
      assert.strictEqual(Object.hasOwn(explicitlyEnabled["~rooms"], "domino365-bots"), true);
    } finally {
      if (previous === undefined) delete process.env.DISABLE_DOMINO365_BOTS;
      else process.env.DISABLE_DOMINO365_BOTS = previous;
    }
  });

  it("keeps sample endpoints, monitor, and playground out of production", () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousDevTools = process.env.ENABLE_DEV_TOOLS;
    try {
      delete process.env.ENABLE_DEV_TOOLS;
      process.env.NODE_ENV = "development";
      assert.strictEqual(areDevToolsEnabled(), false);
      const developmentByDefault = createAppConfig(true) as any;
      assert.strictEqual(Object.hasOwn(developmentByDefault.router.endpoints, "api_hello"), false);

      process.env.ENABLE_DEV_TOOLS = "true";
      assert.strictEqual(areDevToolsEnabled(), true);
      const developmentWithTools = createAppConfig(true) as any;
      assert.strictEqual(Object.hasOwn(developmentWithTools.router.endpoints, "api_hello"), true);

      process.env.NODE_ENV = "production";
      assert.strictEqual(areDevToolsEnabled(), false);
      const production = createAppConfig(true) as any;
      assert.strictEqual(Object.hasOwn(production.router.endpoints, "api_hello"), false);

      const registeredPaths: string[] = [];
      production.options.express({
        get: (path: string) => registeredPaths.push(path),
        use: (path: string) => registeredPaths.push(path),
      });
      assert.deepStrictEqual(registeredPaths, []);
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousDevTools === undefined) delete process.env.ENABLE_DEV_TOOLS;
      else process.env.ENABLE_DEV_TOOLS = previousDevTools;
    }
  });

  it("starts with two humans and two bots in A/B/A/B order", async () => {
    const { room, clients } = await createBotGame();
    assert.strictEqual(room.state.players.length, 4);
    assert.deepStrictEqual(Array.from(room.state.players, (p) => p.teamId), ["A", "B", "A", "B"]);
    assert.deepStrictEqual(Array.from(room.state.players, (p) => p.isBot), [false, false, true, true]);
    assert.ok(room.state.players[2].sessionId === "" && room.state.players[3].sessionId === "");
    for (const client of clients) await client.leave();
  });

  it("bot can play a legal move through the game engine", async () => {
    const { room, clients } = await createBotGame();
    const internal = room as any;
    internal.game.currentPlayerIndex = 2;
    internal.startTurnTimer();
    await waitFor(() => room.state.boardTiles.length === 1);
    assert.strictEqual(room.state.currentPlayerId, room.state.players[3].playerId);
    for (const client of clients) await client.leave();
  });

  it("bot passes through the game engine when it has no legal move", async () => {
    const { room, clients } = await createBotGame();
    const internal = room as any;
    const game = internal.game;
    game.currentPlayerIndex = 2;
    game.board = {
      tiles: [{ tile: { id: "6-6", left: 6, right: 6 } }],
      openEnds: [
        { id: "left", value: 6, sourceTileId: "6-6", countsForSpinnerActivation: true },
        { id: "right", value: 6, sourceTileId: "6-6", countsForSpinnerActivation: true },
      ],
      spinner: null,
      doubleCandidate: null,
    };
    game.players[2].hand = [{ id: "0-0", left: 0, right: 0 }];
    internal.startTurnTimer();
    await waitFor(() => room.state.consecutivePasses === 1);
    assert.strictEqual(room.state.currentPlayerId, room.state.players[3].playerId);
    for (const client of clients) await client.leave();
  });

  it("bot delay and turn timeout cannot execute two actions for one turn", async () => {
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "200";
    const { room, clients } = await createBotGame();
    const internal = room as any;
    internal.turnTimeoutMs = 200;
    internal.game.currentPlayerIndex = 2;
    let actions = 0;
    clients[0].onMessage("move_played", () => actions++);
    clients[0].onMessage("turn_passed", () => actions++);
    internal.startTurnTimer();
    await waitFor(() => actions > 0, 1000);
    internal.stopTurnTimer();
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.strictEqual(actions, 1);
    assert.strictEqual(room.state.boardTiles.length + room.state.consecutivePasses, 1);
    for (const client of clients) await client.leave();
  });

  it("human reconnect remains available in bot rooms", async () => {
    const { room, clients } = await createBotGame();
    const [human] = clients;
    const token = human.reconnectionToken;
    await human.leave(false);
    await waitFor(() => room.state.players[0].connected === false);
    const reconnected = await colyseus.sdk.reconnect(token);
    await waitFor(() => room.state.players[0].connected === true);
    assert.strictEqual(reconnected.sessionId, room.state.players[0].sessionId);
    await reconnected.leave();
    await clients[1].leave();
  });

  it("bots are pre-ready between rounds while humans still ready up", async () => {
    const { room, clients } = await createBotGame();
    const internal = room as any;
    internal.game.status = "round_ended";
    room.state.status = "round_ended";
    room.state.players[2].ready = true;
    room.state.players[3].ready = true;

    clients[0].send("ready");
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(room.state.roundNumber, 1);

    clients[1].send("ready");
    await waitFor(() => room.state.roundNumber === 2);
    assert.strictEqual(room.state.status, "playing");
    for (const client of clients) await client.leave();
  });

  it("normal domino365 rooms contain no bots", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
    const client = await colyseus.connectTo(room, { name: "Human" });
    assert.strictEqual(room.state.players.length, 1);
    assert.strictEqual(room.state.players[0].isBot, false);
    await client.leave();
  });

  it("does not publish bot hands or include them in human private hand messages", async () => {
    const { room, clients } = await createBotGame();
    const received: any[][] = [[], []];
    clients.forEach((client, index) => client.onMessage("your_hand", (data) => received[index].push(data.tiles)));
    clients.forEach((client) => client.send("get_hand"));
    await waitFor(() => received.every((hands) => hands.length > 0));
    assert.ok(received.every((hands) => hands[0].length === 7));
    assert.strictEqual("hands" in room.state, false);
    for (const player of room.state.players) {
      assert.strictEqual("hand" in player, false);
      assert.strictEqual("tiles" in player, false);
    }
    for (const client of clients) await client.leave();
  });
});

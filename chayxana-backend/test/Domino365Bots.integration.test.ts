import assert from "assert";
import { ColyseusTestServer } from "@colyseus/testing";
import appConfig, {
  areDevToolsEnabled,
  createAppConfig,
  isDomino365BotsDisabled,
} from "../src/app.config.js";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { findFirstPlayableDomino365Move } from "../src/games/domino/domino365/Domino365Game.js";
import { settleDomino365Round } from "../src/games/domino/domino365/Domino365RoundManager.js";
import { getTestServer, resetMockAuth, readyUp } from "./testServer.js";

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
    await waitFor(() => room.state.players.length === 4);
    assert.strictEqual(room.state.status, "waiting");
    readyUp([first, second]);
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

      const offersFreeCoins = (config: any) => {
        const paths: unknown[] = [];
        const add = (path: unknown) => paths.push(path);
        config.options.express({ post: add, get: add, delete: add, use: add });
        return paths.includes("/api/rewards/ads/debug-grant");
      };
      // The live server may run without NODE_ENV.
      delete process.env.NODE_ENV;
      assert.strictEqual(offersFreeCoins(createAppConfig(true)), false);
      process.env.NODE_ENV = "development";

      process.env.ENABLE_DEV_TOOLS = "true";
      assert.strictEqual(areDevToolsEnabled(), true);
      assert.strictEqual(offersFreeCoins(createAppConfig(true)), true);
      const developmentWithTools = createAppConfig(true) as any;
      assert.strictEqual(Object.hasOwn(developmentWithTools.router.endpoints, "api_hello"), true);

      process.env.NODE_ENV = "production";
      assert.strictEqual(areDevToolsEnabled(), false);
      const production = createAppConfig(true) as any;
      assert.strictEqual(Object.hasOwn(production.router.endpoints, "api_hello"), false);

      const registeredPaths: string[] = [];
      let globalMiddleware = 0;
      production.options.express({
        post: (path: string) => registeredPaths.push(`POST ${path}`),
        get: (path: string) => registeredPaths.push(path),
        delete: (path: string) => registeredPaths.push(`DELETE ${path}`),
        use: (path: unknown) => {
          if (typeof path === "string") registeredPaths.push(path);
          else globalMiddleware++;
        },
      });
      // Only the JSON body parser applies to every path.
      assert.strictEqual(globalMiddleware, 1);
      assert.deepStrictEqual(registeredPaths, [
        "POST /api/wallet/initialize",
        "/api/rewards/daily/status",
        "POST /api/rewards/daily/claim",
        "POST /api/rewards/ads/session",
        "/api/rewards/ads/availability",
        "/api/rewards/ads/status",
        "/api/rewards/ads/ssv",
        "/api/app-content/privacy-policy",
        "/api/app-content/terms-and-privacy",
        "/api/app-content/help-support",
        "POST /api/admin/announcements/system",
        "/api/leaderboard/domino365", "/api/leaderboard/domino101",
        "/api/leaderboard/gifts",
        "POST /api/friends/requests/notify",
        "POST /api/chats/messages/notify",
        "POST /api/games/invites",
        "POST /api/gifts",
        "POST /api/players/reports",
        "/privacy",
        "/account-deletion",
        "DELETE /api/account",
        "POST /api/purchases/google-play",
      ]);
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
    const bots = room.state.players.filter((p) => p.isBot);
    for (const bot of bots) {
      assert.match(bot.name, /^(Player [0-9A-Za-z]{8}|\p{L}{2,20})$/u);
    }
    assert.strictEqual(new Set(bots.map((b) => b.name)).size, bots.length);
    assert.ok(room.state.players[2].sessionId === "" && room.state.players[3].sessionId === "");
    for (const client of clients) await client.leave();
  });

  it("sends a third human to another room while a full bot room waits for ready", async () => {
    const first = await colyseus.sdk.joinOrCreate("domino365-bots", { name: "Human A" });
    const second = await colyseus.sdk.joinOrCreate("domino365-bots", { name: "Human B" });
    assert.strictEqual(second.roomId, first.roomId);
    const third = await colyseus.sdk.joinOrCreate("domino365-bots", { name: "Human C" });
    assert.notStrictEqual(third.roomId, first.roomId);
    for (const client of [first, second, third]) await client.leave();
  });

  it("bot can play a legal move through the game engine", async () => {
    const { room, clients } = await createBotGame();
    const internal = room as any;
    internal.game.currentPlayerIndex = 2;
    internal.game.roundNumber = 2;
    internal.startTurnTimer();
    await waitFor(() => room.state.boardTiles.length === 1);
    assert.strictEqual(room.state.currentPlayerId, room.state.players[3].playerId);
    for (const client of clients) await client.leave();
  });

  it("bot passes through the game engine when it has no legal move", async () => {
    // The next bot must not move before the pass has been checked.
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "24000";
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
    // The next player can answer; otherwise that pass would be counted as well.
    game.players[3].hand = [{ id: "5-6", left: 5, right: 6 }];
    internal.startTurnTimer();
    assert.strictEqual(room.state.consecutivePasses, 1);
    assert.strictEqual(room.state.currentPlayerId, room.state.players[3].playerId);
    for (const client of clients) await client.leave();
  });

  it("bot delay and turn timeout cannot execute two actions for one turn", async () => {
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "200";
    const { room, clients } = await createBotGame();
    const internal = room as any;
    internal.turnTimeoutMs = 200;
    internal.game.currentPlayerIndex = 2;
    internal.game.roundNumber = 2;
    // Whatever the bot plays fits the next hand. With a random deal the next
    // player may have to pass at once, which is a second action of another turn.
    const hand = (tiles: [number, number][]) =>
      tiles.map(([left, right]) => ({ id: `${left}-${right}`, left, right }));
    internal.game.players[2].hand = hand([[6, 6], [5, 6]]);
    internal.game.players[3].hand = hand([[4, 6], [3, 6]]);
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

  it("the shuffle at the start of a round is not taken from the first turn", async () => {
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "24000";
    const { room, clients } = await createBotGame();
    const internal = room as any;
    const left = () => room.state.turnExpiresAt - Date.now();
    const checkFirstTurn = () => {
      assert.strictEqual(room.state.turnDurationMs, 27_600);
      assert.ok(left() > 25_000 && left() <= 27_600, `${left()} ms left`);
    };
    checkFirstTurn();

    const first = internal.game.players[internal.game.currentPlayerIndex];
    const move = findFirstPlayableDomino365Move(internal.game.board, first.hand, true)!;
    // The next player can always answer, so the turn is timed.
    for (const player of internal.game.players) {
      if (player !== first) player.hand = [{ id: "2-2", left: 2, right: 2 }, { id: "3-3", left: 3, right: 3 }];
    }
    internal.executePlay(first.playerId, move.tileId, move.endId);
    assert.strictEqual(room.state.turnDurationMs, 25_000);
    assert.ok(left() <= 25_000);

    internal.stopTurnTimer();
    internal.game.status = "round_ended";
    internal.game.roundResult = settleDomino365Round({
      players: internal.game.players.map((player: any) => ({ ...player, hand: [] })),
      scores: internal.game.scores,
      endReason: { type: "blocked" },
      endgameMode: internal.game.endgameMode,
    });
    room.state.status = "round_ended";
    for (const player of room.state.players) player.ready = player.isBot;
    readyUp(clients);
    await waitFor(() => room.state.roundNumber === 2);
    checkFirstTurn();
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
    internal.game.roundResult = settleDomino365Round({
      players: internal.game.players.map((player: any) => ({ ...player, hand: [] })),
      scores: internal.game.scores,
      endReason: { type: "blocked" },
      endgameMode: internal.game.endgameMode,
    });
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

  describe("shown pass", () => {
    beforeEach(() => { process.env.DOMINO365_PASS_SHOWN_MS = "300"; });
    afterEach(() => { process.env.DOMINO365_PASS_SHOWN_MS = "0"; });

    /** Seat 0 has nothing to play on a 6-6; `others` tells whether the rest has. */
    async function stuckTurn(others: boolean) {
      const { room, clients } = await createBotGame();
      const internal = room as any;
      internal.stopTurnTimer();
      const events: string[] = [];
      clients[1].onMessage("pass_started", (e: any) => events.push(`start ${e.playerId}`));
      clients[1].onMessage("turn_passed", (e: any) => events.push(`passed ${e.playerId}`));
      const game = internal.game;
      game.roundNumber = 2;
      game.board = {
        tiles: [{ tile: { id: "6-6", left: 6, right: 6 } }],
        openEnds: [
          { id: "left", value: 6, sourceTileId: "6-6", countsForSpinnerActivation: true },
          { id: "right", value: 6, sourceTileId: "6-6", countsForSpinnerActivation: true },
        ],
        spinner: null,
        doubleCandidate: null,
      };
      game.players.forEach((player: any, seat: number) => {
        player.hand = others && seat > 0
          ? [{ id: `${seat}-6`, left: seat, right: 6 }, { id: "0-1", left: 0, right: 1 }]
          : [{ id: `0-${seat}`, left: 0, right: seat }];
      });
      game.currentPlayerIndex = 0;
      internal.syncPublicState();
      internal.startTurnTimer();
      return { room, clients, internal, events, ids: game.players.map((p: any) => p.playerId) };
    }

    it("keeps the turn until the pass has been shown", async () => {
      const { room, clients, events, ids } = await stuckTurn(true);
      await waitFor(() => events.length === 1);
      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.deepStrictEqual(events, [`start ${ids[0]}`]);
      assert.strictEqual(room.state.currentPlayerId, ids[0]);
      assert.strictEqual(room.state.turnExpiresAt, 0);

      await waitFor(() => events.length === 2);
      assert.deepStrictEqual(events, [`start ${ids[0]}`, `passed ${ids[0]}`]);
      assert.strictEqual(room.state.currentPlayerId, ids[1]);
      assert.ok(room.state.turnExpiresAt > Date.now());
      for (const client of clients) await client.leave();
    });

    it("goes on once when the passing player disconnects or is replaced by a bot", async () => {
      for (const consented of [false, true]) {
        const { room, clients, events, ids } = await stuckTurn(true);
        await waitFor(() => events.length === 1);
        await clients[0].leave(consented);
        await waitFor(() => events.length === 2);
        assert.deepStrictEqual(events, [`start ${ids[0]}`, `passed ${ids[0]}`]);
        assert.strictEqual(room.state.currentPlayerId, ids[1]);
        await clients[1].leave();
      }
    });

    it("lets everybody pass in turn when the game is blocked", async () => {
      const { room, clients, internal, events, ids } = await stuckTurn(false);
      await waitFor(() => room.state.status !== "playing");
      assert.ok(internal.game.roundResult);
      assert.strictEqual(internal.passTimer, null);
      await waitFor(() => events.length === 2 * ids.length);
      assert.deepStrictEqual(
        events,
        ids.flatMap((id: string) => [`start ${id}`, `passed ${id}`])
      );
      for (const client of clients) await client.leave();
    });
  });

  describe("round break", () => {
    let previous: string | undefined;
    beforeEach(() => { previous = process.env.DOMINO365_ROUND_BREAK_MS; });
    afterEach(() => {
      if (previous === undefined) delete process.env.DOMINO365_ROUND_BREAK_MS;
      else process.env.DOMINO365_ROUND_BREAK_MS = previous;
    });

    async function endedRound(breakMs?: string) {
      if (breakMs === undefined) delete process.env.DOMINO365_ROUND_BREAK_MS;
      else process.env.DOMINO365_ROUND_BREAK_MS = breakMs;
      const { room, clients } = await createBotGame();
      const internal = room as any;
      internal.stopTurnTimer();
      const delays: number[] = [];
      const setTimer = internal.clock.setTimeout.bind(internal.clock);
      internal.clock.setTimeout = (callback: () => void, delay: number) => {
        delays.push(delay);
        return setTimer(callback, delay);
      };
      internal.game.status = "round_ended";
      internal.game.roundResult = settleDomino365Round({
        players: internal.game.players.map((player: any) => ({ ...player, hand: [] })),
        scores: internal.game.scores,
        endReason: { type: "blocked" },
        endgameMode: internal.game.endgameMode,
      });
      internal.syncPublicState();
      internal.broadcastRoundResultIfNeeded();
      internal.clock.setTimeout = setTimer;
      return { room, clients, internal, delays };
    }

    it("lasts 15 seconds unless everybody is ready earlier", async () => {
      const { room, clients, internal, delays } = await endedRound();
      assert.deepStrictEqual(delays, [15_000]);
      readyUp(clients);
      await waitFor(() => room.state.roundNumber === 2);
      assert.strictEqual(internal.roundBreakTimer, null);
      for (const client of clients) await client.leave();
    });

    it("starts the next round without a missing player, whose late ready is ignored", async () => {
      const { room, clients } = await endedRound("80");
      let errors = 0;
      clients[1].onMessage("game_error", () => errors++);
      clients[0].send("ready");
      await waitFor(() => room.state.roundNumber === 2);
      assert.strictEqual(room.state.status, "playing");
      assert.strictEqual(room.state.players[1].ready, false);
      clients[1].send("ready");
      await new Promise((resolve) => setTimeout(resolve, 120));
      assert.strictEqual(errors, 0);
      assert.strictEqual(room.state.players[1].ready, false);
      assert.strictEqual(room.state.roundNumber, 2);
      for (const client of clients) await client.leave();
    });

    it("does not start a round after the game was abandoned", async () => {
      const { room, clients, internal } = await endedRound("80");
      internal.abandonGame();
      assert.strictEqual(internal.roundBreakTimer, null);
      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.strictEqual(room.state.roundNumber, 1);
      assert.strictEqual(room.state.status, "abandoned");
      for (const client of clients) await client.leave();
    });
  });

  it("completes a real bot round once, reconnects a human, and continues into the next round", async () => {
    const { room, clients } = await createBotGame();
    const internal = room as any;
    const liveClients: any[] = [...clients];
    const roundEndedCounts = [0, 0];
    let remainingHands: any;
    let botActions = 0;
    let humanActions = 0;

    const observe = (client: any, index: number) => {
      client.onMessage("round_ended", (event: any) => {
        roundEndedCounts[index]++;
        remainingHands = event.remainingHands;
      });
      client.onMessage("move_played", (event: any) => {
        if (String(event.playerId).startsWith("bot:")) botActions++;
        else humanActions++;
      });
      client.onMessage("turn_passed", (event: any) => {
        if (String(event.playerId).startsWith("bot:")) botActions++;
        else humanActions++;
      });
    };
    liveClients.forEach(observe);

    const reconnectHumanOnTurn = async () => {
      const human = liveClients[0];
      const seat = room.state.players[0].seatIndex;
      const team = room.state.players[0].teamId;
      const sessionId = human.sessionId;
      const token = human.reconnectionToken;
      await human.leave(false);
      await waitFor(() => room.state.players[0].connected === false);
      assert.ok(room.state.turnExpiresAt > 0);
      const reconnected = await colyseus.sdk.reconnect(token);
      liveClients[0] = reconnected;
      observe(reconnected, 0);
      await waitFor(() => room.state.players[0].connected === true);
      assert.equal(reconnected.sessionId, sessionId);
      assert.equal(room.state.players[0].seatIndex, seat);
      assert.equal(room.state.players[0].teamId, team);
      assert.ok(room.state.turnExpiresAt > 0);
    };

    let reconnected = false;
    const driveUntilRoundEnds = async () => {
      const deadline = Date.now() + 20_000;
      while (room.state.status === "playing") {
        if (Date.now() > deadline) throw new Error("Timed out waiting for full round");
        const game = internal.game;
        const player = game.players[game.currentPlayerIndex];
        const humanIndex = liveClients.findIndex((client) => client.sessionId === player.playerId);
        if (humanIndex >= 0) {
          if (!reconnected && humanIndex === 0) {
            await reconnectHumanOnTurn();
            reconnected = true;
          }
          const move = findFirstPlayableDomino365Move(
            game.board,
            player.hand,
            game.roundNumber === 1 && game.board.tiles.length === 0,
          );
          if (move) liveClients[humanIndex].send("play_tile", { tileId: move.tileId, endId: move.endId });
          else liveClients[humanIndex].send("pass_turn");
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };

    // Make a short but valid sequence of turns through room handlers; bots still choose
    // their moves normally and the engine decides when the round is actually over.
    internal.turnTimeoutMs = 2500;
    await driveUntilRoundEnds();
    assert.equal(room.state.status, "round_ended");
    assert.equal(reconnected, true);
    await waitFor(() => roundEndedCounts[0] === 1 && roundEndedCounts[1] === 1);
    assert.equal(roundEndedCounts[0], 1);
    assert.equal(roundEndedCounts[1], 1);
    assert.deepEqual(
      remainingHands,
      Object.fromEntries(internal.game.players.map((player: any) => [player.playerId, player.hand]))
    );
    assert.ok(botActions > 0);

    const settledScores = { A: room.state.scoreA, B: room.state.scoreB };
    const oldEpoch = internal.turnEpoch - 1;
    assert.throws(
      () => internal.executePass(room.state.currentPlayerId),
      /Game is not currently playing/
    );
    internal.handleTurnTimeout(oldEpoch);
    assert.deepEqual({ A: room.state.scoreA, B: room.state.scoreB }, settledScores);
    assert.equal(roundEndedCounts[0], 1);
    assert.equal(roundEndedCounts[1], 1);

    assert.equal(room.state.players[2].ready, true);
    assert.equal(room.state.players[3].ready, true);
    liveClients[0].send("ready");
    liveClients[1].send("ready");
    await waitFor(() => room.state.roundNumber === 2);
    assert.equal(room.state.status, "playing");
    assert.deepEqual({ A: room.state.scoreA, B: room.state.scoreB }, settledScores);

    const botActionsBeforeRoundTwo = botActions;
    const humanActionsBeforeRoundTwo = humanActions;
    const roundTwoDeadline = Date.now() + 5000;
    // Either side may start the round, so wait until both have acted.
    while (
      (botActions === botActionsBeforeRoundTwo || humanActions === humanActionsBeforeRoundTwo) &&
      room.state.status === "playing" &&
      Date.now() < roundTwoDeadline
    ) {
      const game = internal.game;
      const player = game.players[game.currentPlayerIndex];
      const humanIndex = liveClients.findIndex((client) => client.sessionId === player.playerId);
      if (humanIndex >= 0) {
        const move = findFirstPlayableDomino365Move(
            game.board,
            player.hand,
            game.roundNumber === 1 && game.board.tiles.length === 0,
          );
        if (move) liveClients[humanIndex].send("play_tile", { tileId: move.tileId, endId: move.endId });
        else liveClients[humanIndex].send("pass_turn");
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(botActions > botActionsBeforeRoundTwo, "bots should act in the next round");
    assert.ok(humanActions > humanActionsBeforeRoundTwo, "a real player should act in the next round");
    for (const client of liveClients) await client.leave();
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

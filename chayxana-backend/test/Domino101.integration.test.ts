import assert from "node:assert/strict";
import type { ColyseusTestServer } from "@colyseus/testing";
import { getTestServer, readyUp, resetMockAuth, resetMockLedger, testBalances, testForfeits } from "./testServer.js";

const t = (id: string) => {
  const [left, right] = id.split("-").map(Number);
  return { id, left, right };
};

describe("Domino 101 rooms", () => {
  let colyseus: ColyseusTestServer<any>;
  const previousDelay = process.env.DOMINO365_BOT_MOVE_DELAY_MS;

  before(async () => {
    colyseus = await getTestServer();
    resetMockAuth();
  });
  beforeEach(async () => {
    await colyseus.cleanup();
    resetMockLedger();
  });
  after(async () => {
    if (previousDelay === undefined) delete process.env.DOMINO365_BOT_MOVE_DELAY_MS;
    else process.env.DOMINO365_BOT_MOVE_DELAY_MS = previousDelay;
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

  async function start(names: string[], players?: number) {
    const room: any = await colyseus.createRoom("domino101", { stake: 100, players });
    const clients: any[] = [];
    for (const name of names) {
      testBalances.set(`uid-${name}`, 100);
      const client: any = await colyseus.sdk.joinById(room.roomId, { token: `mock-token-${name}` });
      client.messages = [];
      client.onMessage("*", (type: string, message: any) => client.messages.push({ type, message }));
      clients.push(client);
    }
    for (let i = names.length; i < (players ?? 2); i++) room.addOneAutoBot();
    readyUp(clients);
    await waitFor(() => room.state.status === "playing");
    return { room, clients };
  }

  /** Lays out a round in progress; the first player is to move. */
  function arrange(room: any, hands: string[][], stock: string[]) {
    room.game = {
      ...room.game,
      players: room.game.players.map((player: any, index: number) => ({
        ...player, hand: hands[index].map(t),
      })),
      stock: stock.map(t),
      openingTileId: null,
      currentPlayerIndex: 0,
    };
    room.syncPublicState();
    room.startTurnTimer();
  }
  const received = (client: any, type: string) =>
    client.messages.filter((item: any) => item.type === type).map((item: any) => item.message);

  it("starts with two players and tells stock and opening tile", async () => {
    const { room, clients } = await start(["a", "b"]);
    assert.deepEqual([...room.state.players].map((player: any) => player.teamId), ["A", "B"]);
    assert.equal(room.state.stockCount, 14);
    assert.equal(room.state.openingTileId, room.game.openingTileId);
    assert.equal(room.locked, true);
    await assert.rejects(() =>
      colyseus.sdk.joinById(room.roomId, { token: "mock-token-late" }));
    await waitFor(() => received(clients[0], "your_hand").length > 0);
    assert.equal(received(clients[0], "your_hand")[0].tiles.length, 7);
  });

  it("lists its rooms only in its own lobby", async () => {
    const room = await colyseus.createRoom("domino101", { stake: 250 });
    const read = async (name: string) => {
      const lobby: any = await colyseus.sdk.joinOrCreate(name);
      const rooms = await new Promise<any[]>((resolve) => {
        lobby.onMessage("rooms", resolve);
        lobby.send("get_rooms");
      });
      await lobby.leave();
      return rooms;
    };
    assert.deepEqual(await read("domino101-lobby"), [{
      roomId: room.roomId, roomType: "domino101", players: 0, maxPlayers: 2,
      stake: 250, status: "waiting", joinable: true,
    }]);
    assert.deepEqual(await read("domino365-lobby"), []);
  });

  it("seats four players in two teams when the creator asks for it", async () => {
    const { room, clients } = await start(["a", "b", "c", "d"], 4);
    assert.deepEqual([...room.state.players].map((player: any) => player.teamId), ["A", "B", "A", "B"]);
    assert.equal(room.state.stockCount, 0);
    assert.equal(room.state.openingTileId, "1-1");

    room.statsRecordingStarted = true;
    room.game.scores = { A: 90, B: 0 };
    arrange(room, [["1-1"], ["5-6"], ["0-0"], ["0-2"]], []);
    clients[0].send("play_tile", { tileId: "1-1" });
    await waitFor(() => received(clients[3], "game_finished").length === 1);
    assert.deepEqual(received(clients[3], "game_finished")[0].scores, { A: 103, B: 0 });
    await waitFor(() => testBalances.get("uid-a") === 200 && testBalances.get("uid-c") === 200);
    assert.deepEqual([testBalances.get("uid-b"), testBalances.get("uid-d")], [0, 0]);
  });

  it("waits for all four seats, lists the size and fills up with bots", async () => {
    const room: any = await colyseus.createRoom("domino101", { stake: 100, players: 4 });
    const clients = [
      await colyseus.sdk.joinById(room.roomId, { token: "mock-token-a" }),
      await colyseus.sdk.joinById(room.roomId, { token: "mock-token-b" }),
    ];
    readyUp(clients);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(room.state.status, "waiting");
    const lobby: any = await colyseus.sdk.joinOrCreate("domino101-lobby");
    const rooms = await new Promise<any[]>((resolve) => {
      lobby.onMessage("rooms", resolve);
      lobby.send("get_rooms");
    });
    assert.deepEqual([rooms[0].players, rooms[0].maxPlayers], [2, 4]);
    room.addOneAutoBot();
    room.addOneAutoBot();
    await waitFor(() => room.state.status === "playing");
  });

  it("gives the winner 10 points for a lone 0-0", async () => {
    const { room, clients } = await start(["a", "b"]);
    arrange(room, [["1-1"], ["0-0"]], []);
    clients[0].send("play_tile", { tileId: "1-1" });
    await waitFor(() => received(clients[0], "round_ended").length === 1);
    const event = received(clients[0], "round_ended")[0];
    assert.deepEqual(event.handPoints, { [clients[0].sessionId]: 0, [clients[1].sessionId]: 10 });
    assert.deepEqual(event.scores, { A: 10, B: 0 });
  });

  it("shows everybody the points kept after a tie", async () => {
    const { room, clients } = await start(["a", "b"]);
    arrange(room, [["1-1", "2-2"], ["0-4"]], []);
    clients[0].send("play_tile", { tileId: "1-1" });
    await waitFor(() => received(clients[1], "round_ended").length === 1);
    const event = received(clients[1], "round_ended")[0];
    assert.deepEqual([event.carriedPoints, event.carriedPointsWon], [8, 0]);
    assert.equal(room.state.carriedPoints, 8);
    for (const client of clients) client.send("ready");
    await waitFor(() => room.state.status === "playing" && room.state.roundNumber === 2);
    assert.equal(room.state.carriedPoints, 8);
  });

  it("rejects any other number of players", async () => {
    for (const players of [0, 1, 3, 5, "4"]) {
      await assert.rejects(
        () => colyseus.sdk.create("domino101", { stake: 100, players, token: "mock-token-x" }),
        /Invalid Domino 101 player count/,
      );
    }
  });

  it("lets a player draw privately and keep the turn", async () => {
    const { room, clients } = await start(["a", "b"]);
    arrange(room, [["1-1", "5-5"], ["0-2", "0-3"]], ["4-4", "1-6"]);
    // The hand that was really dealt is random and may hold any tile.
    await waitFor(() => received(clients[0], "your_hand").length > 0);
    const dealt = received(clients[0], "your_hand").length;
    clients[0].send("play_tile", { tileId: "1-1" });
    await waitFor(() => room.state.currentPlayerId === clients[1].sessionId);

    clients[0].send("draw_tile");
    await waitFor(() => received(clients[0], "game_error").length === 1);
    clients[1].send("draw_tile");
    await waitFor(() => room.state.stockCount === 1);
    assert.equal(room.state.currentPlayerId, clients[1].sessionId);
    assert.equal(room.state.players[1].handCount, 3);
    await waitFor(() => received(clients[0], "tile_drawn").length === 1);
    assert.deepEqual(received(clients[0], "tile_drawn")[0], {
      playerId: clients[1].sessionId, count: 1, stockCount: 1,
    });
    assert.ok(!JSON.stringify(received(clients[0], "your_hand").slice(dealt)).includes("4-4"));
    assert.ok(room.state.turnDurationMs >= 10_000 && room.state.turnDurationMs <= 25_000);
  });

  it("draws and plays for a player whose time is up", async () => {
    const { room, clients } = await start(["a", "b"]);
    arrange(room, [["1-1", "5-5"], ["0-2", "0-3"]], ["4-4", "1-6", "0-0"]);
    clients[0].send("play_tile", { tileId: "1-1" });
    await waitFor(() => room.state.currentPlayerId === clients[1].sessionId);
    room.handleTurnTimeout();
    assert.equal(room.state.currentPlayerId, clients[0].sessionId);
    assert.equal(room.state.boardTiles.length, 2);
    assert.equal(room.state.stockCount, 1);
    await waitFor(() => received(clients[0], "tile_drawn").length === 1);
    assert.equal(received(clients[0], "tile_drawn")[0].count, 2);
  });

  it("passes by itself once the stock is empty", async () => {
    const { room, clients } = await start(["a", "b"]);
    arrange(room, [["1-1", "1-5"], ["0-2"]], []);
    clients[0].send("play_tile", { tileId: "1-1" });
    await waitFor(() => received(clients[0], "turn_passed").length === 1);
    assert.equal(room.state.currentPlayerId, clients[0].sessionId);
  });

  it("pays the winner both stakes", async () => {
    const { room, clients } = await start(["a", "b"]);
    room.statsRecordingStarted = true;
    room.game.scores = { A: 95, B: 99 };
    arrange(room, [["1-1"], ["5-6"]], ["0-0"]);
    clients[0].send("play_tile", { tileId: "1-1" });
    await waitFor(() => received(clients[1], "game_finished").length === 1);
    const event = received(clients[1], "game_finished")[0];
    assert.deepEqual(event.scores, { A: 106, B: 99 });
    assert.equal(event.winnerTeamId, "A");
    assert.equal(event.prizePerPlayer, 200);
    await waitFor(() => testBalances.get("uid-a") === 200);
    assert.equal(testBalances.get("uid-b"), 0);
    assert.deepEqual(testForfeits, ["uid-b"]);
  });

  it("is played by a bot that draws by itself", async () => {
    process.env.DOMINO365_BOT_MOVE_DELAY_MS = "0";
    const { room, clients } = await start(["a"]);
    arrange(room, [["1-1", "5-5", "6-6"], ["0-2", "0-3"]], ["4-4", "3-3", "1-6", "0-0"]);
    clients[0].send("play_tile", { tileId: "1-1" });
    await waitFor(() => room.state.boardTiles.length === 2);
    assert.equal(room.state.stockCount, 1);
    assert.equal(received(clients[0], "tile_drawn").length, 3);
  });
});

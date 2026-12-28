import assert from "assert";
import { ColyseusTestServer } from "@colyseus/testing";

import appConfig from "../src/app.config.js";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { Domino365Room } from "../src/rooms/Domino365Room.js";
import { getTestServer, readyUp } from "./testServer.js";

describe("Domino 365 Real Multiplayer Integration Tests", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;

  before(async () => {
    colyseus = await getTestServer();
  });

  after(async () => {
    await colyseus.cleanup();
  });

  beforeEach(async () => {
    await colyseus.cleanup();
  });

  async function createFourPlayers() {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});

    const clients = [];
    const receivedHands: Map<string, any[]> = new Map();

    for (let i = 0; i < 4; i++) {
      const client = await colyseus.connectTo(room, { name: `Player ${i + 1}` });
      client.onMessage("your_hand", (message: any) => {
        receivedHands.set(client.sessionId, message.tiles);
      });
      clients.push(client);
    }

    readyUp(clients);
    await waitForCondition(() => room.state.status === "playing");

    // Request private hand for all clients to ensure hand reception
    for (const client of clients) {
      client.send("get_hand");
    }

    // Wait until all 4 clients have received their hand
    await waitForCondition(() => receivedHands.size === 4, 3000);

    return { room, clients, receivedHands };
  }

  function waitForCondition(
    condition: () => boolean,
    timeout = 3000
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const started = Date.now();

      const check = () => {
        if (condition()) {
          resolve();
          return;
        }

        if (Date.now() - started > timeout) {
          reject(new Error("Condition timed out"));
          return;
        }

        setTimeout(check, 10);
      };

      check();
    });
  }

  function waitForMessage<T = any>(client: any, type: string, timeout = 3000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timeout waiting for message '${type}'`));
      }, timeout);

      client.onMessage(type, (data: T) => {
        clearTimeout(timer);
        resolve(data);
      });
    });
  }

  it("should connect 4 players to the same room and start the game once all are ready", async () => {
    const { room, clients } = await createFourPlayers();

    assert.strictEqual(clients.length, 4);

    // 4 clients must share the exact same room ID
    const firstRoomId = clients[0].roomId;
    for (const client of clients) {
      assert.strictEqual(client.roomId, firstRoomId);
      assert.strictEqual(client.roomId, room.roomId);
    }

    // Status must be 'playing'
    assert.strictEqual(room.state.status, "playing");
    assert.strictEqual(room.state.players.length, 4);

    // Teams must alternate A-B-A-B
    assert.strictEqual(room.state.players[0].teamId, "A");
    assert.strictEqual(room.state.players[1].teamId, "B");
    assert.strictEqual(room.state.players[2].teamId, "A");
    assert.strictEqual(room.state.players[3].teamId, "B");

    for (const client of clients) {
      await client.leave();
    }
  });

  it("should deal 7 private tiles to each player and keep hands private", async () => {
    const { room, clients, receivedHands } = await createFourPlayers();

    assert.strictEqual(receivedHands.size, 4);

    const allTiles: any[] = [];
    for (const [sessionId, hand] of receivedHands.entries()) {
      assert.strictEqual(hand.length, 7, `Player ${sessionId} must have 7 tiles`);
      allTiles.push(...hand);
    }

    // 28 unique tiles total
    assert.strictEqual(allTiles.length, 28);
    const tileIds = new Set(allTiles.map((t) => t.id));
    assert.strictEqual(tileIds.size, 28);

    // Hands must NOT be in public room state
    assert.strictEqual("hands" in room.state, false);
    assert.strictEqual("playerHands" in room.state, false);

    for (const client of clients) {
      await client.leave();
    }
  });

  it("should reject a move from a player whose turn has not arrived", async () => {
    const { room, clients, receivedHands } = await createFourPlayers();

    const activePlayerId = room.state.currentPlayerId;
    const inactiveClient = clients.find((c) => c.sessionId !== activePlayerId)!;
    const inactiveHand = receivedHands.get(inactiveClient.sessionId)!;

    const errorPromise = waitForMessage(inactiveClient, "game_error");

    inactiveClient.send("play_tile", {
      tileId: inactiveHand[0].id,
    });

    const error = await errorPromise;
    assert.strictEqual(error.message, "It is not this player's turn");
    assert.strictEqual(room.state.boardTiles.length, 0);

    for (const client of clients) {
      await client.leave();
    }
  });

  it("should allow the active player to place a valid opening tile", async () => {
    const { room, clients, receivedHands } = await createFourPlayers();

    const activePlayerId = room.state.currentPlayerId;
    const activeClient = clients.find((c) => c.sessionId === activePlayerId)!;
    const activeHand = receivedHands.get(activeClient.sessionId)!;
    const tileToPlay = activeHand.find((tile) =>
      Math.min(tile.left, tile.right) === 2 && Math.max(tile.left, tile.right) === 3
    )!;

    const movePromise = waitForMessage(activeClient, "move_played");

    activeClient.send("play_tile", {
      tileId: tileToPlay.id,
    });

    const moveData = await movePromise;
    assert.strictEqual(moveData.playerId, activePlayerId);
    assert.strictEqual(moveData.tileId, tileToPlay.id);

    await waitForCondition(() => room.state.boardTiles.length === 1);

    assert.strictEqual(room.state.boardTiles.length, 1);
    assert.strictEqual(room.state.boardTiles[0].id, tileToPlay.id);
    assert.notStrictEqual(room.state.currentPlayerId, activePlayerId);

    for (const client of clients) {
      await client.leave();
    }
  });

  it("should reject a non-2-3 tile as the first move", async () => {
    const { room, clients, receivedHands } = await createFourPlayers();

    const activePlayerId = room.state.currentPlayerId;
    const activeClient = clients.find((client) => client.sessionId === activePlayerId)!;
    const activeHand = receivedHands.get(activeClient.sessionId)!;
    const invalidTile = activeHand.find((tile) =>
      Math.min(tile.left, tile.right) !== 2 || Math.max(tile.left, tile.right) !== 3
    )!;

    const errorPromise = waitForMessage(activeClient, "game_error");
    activeClient.send("play_tile", { tileId: invalidTile.id });

    const error = await errorPromise;
    assert.strictEqual(error.message, "The 2-3 tile must be played as the opening move");
    assert.strictEqual(room.state.boardTiles.length, 0);

    for (const client of clients) await client.leave();
  });

  it("should reject pass_turn when player has playable tiles", async () => {
    const { room, clients } = await createFourPlayers();

    const activePlayerId = room.state.currentPlayerId;
    const activeClient = clients.find((c) => c.sessionId === activePlayerId)!;

    const errorPromise = waitForMessage(activeClient, "game_error");

    // Board is empty so player always has a playable tile on open board
    activeClient.send("pass_turn");

    const error = await errorPromise;
    assert.strictEqual(error.message, "Player has a playable tile and cannot pass");
    assert.strictEqual(room.state.consecutivePasses, 0);

    for (const client of clients) {
      await client.leave();
    }
  });

  it("should allow pass_turn when player has no playable tiles", async () => {
    const { room, clients } = await createFourPlayers();
    const r = room as unknown as Domino365Room;

    const activePlayerId = room.state.currentPlayerId;
    const activeClient = clients.find((c) => c.sessionId === activePlayerId)!;

    // Simulate board with tiles and empty current player's hand so they cannot play
    const game = (r as any).game;
    const currentPlayer = game.players[game.currentPlayerIndex];
    currentPlayer.hand = [];
    // The next player can answer; otherwise that pass would be counted as well.
    game.players[(game.currentPlayerIndex + 1) % 4].hand = [{ id: "5-6", left: 5, right: 6 }];

    // Place one tile on board so it is not an empty board
    game.board = {
      tiles: [{ tile: { id: "6-6", left: 6, right: 6 } }],
      openEnds: [
        { id: "end_6_0", value: 6, sourceTileId: "6-6", countsForSpinnerActivation: true },
        { id: "end_6_1", value: 6, sourceTileId: "6-6", countsForSpinnerActivation: true },
      ],
      spinner: null,
      doubleCandidate: null,
    };

    const passPromise = waitForMessage(activeClient, "turn_passed");

    activeClient.send("pass_turn");

    const passData = await passPromise;
    assert.strictEqual(passData.playerId, activePlayerId);
    assert.strictEqual(passData.consecutivePasses, 1);
    assert.strictEqual(room.state.consecutivePasses, 1);

    for (const client of clients) {
      await client.leave();
    }
  });

  it("a player who gives up does not halve the XP of the others", async () => {
    const { room, clients } = await createFourPlayers();
    await clients[1].leave();
    await waitForCondition(() => room.state.players[1].isBot);
    assert.strictEqual((room as any).realPlayersAtStart, 4);
    for (const client of [clients[0], clients[2], clients[3]]) await client.leave();
  });

  it("should handle disconnect and successful reconnection seamlessly", async () => {
    const { room, clients } = await createFourPlayers();

    const activePlayerId = room.state.currentPlayerId;
    const activeClient = clients.find((c) => c.sessionId === activePlayerId)!;
    const reconnectionToken = activeClient.reconnectionToken;

    assert.ok(reconnectionToken.length > 0);

    // Disconnect active player
    await activeClient.leave(false);

    const turnExpiresAt = room.state.turnExpiresAt;

    // Check player is marked disconnected while the turn goes on
    await waitForCondition(() => !room.state.players.find((p) => p.sessionId === activePlayerId)!.connected);
    assert.strictEqual(room.state.turnExpiresAt, turnExpiresAt);

    // Reconnect using token
    const reconnectedClient = await colyseus.sdk.reconnect(reconnectionToken);
    assert.strictEqual(reconnectedClient.sessionId, activePlayerId);

    // Player marked connected again
    await waitForCondition(() => room.state.players.find((p) => p.sessionId === activePlayerId)!.connected);
    assert.strictEqual(room.state.players.find((p) => p.sessionId === activePlayerId)!.connected, true);

    // Still the same turn with the same deadline
    assert.strictEqual(room.state.turnExpiresAt, turnExpiresAt);

    for (const client of clients) {
      if (client.sessionId !== activePlayerId) {
        await client.leave();
      }
    }
    await reconnectedClient.leave();
  });

  it("should transition to abandoned when reconnection fails or is abandoned", async () => {
    const { room, clients } = await createFourPlayers();
    const r = room as unknown as Domino365Room;

    assert.strictEqual(room.state.status, "playing");

    // Abandon game directly
    (r as any).abandonGame(clients[0].sessionId);

    assert.strictEqual(room.state.status, "abandoned");
    assert.strictEqual(room.state.turnExpiresAt, 0);

    for (const client of clients) {
      await client.leave();
    }
  });

  it("should publish tile attachment and open-end topology to public state", async () => {
    const { room, clients, receivedHands } = await createFourPlayers();

    const activePlayerId = room.state.currentPlayerId;
    const activeClient = clients.find(
      (client) => client.sessionId === activePlayerId
    )!;

    const activeHand = receivedHands.get(activeClient.sessionId)!;

    // The first tile is mandatory for session round one.
    const openingTile = activeHand.find((tile) => {
      if (Math.min(tile.left, tile.right) !== 2 || Math.max(tile.left, tile.right) !== 3) {
        return false;
      }
      const nextPlayer = room.state.players.find(
        (player) => player.sessionId !== activePlayerId &&
          player.seatIndex ===
            (room.state.players.find(
              (p) => p.sessionId === activePlayerId
            )!.seatIndex + 1) % 4
      );

      if (!nextPlayer) return false;

      const nextHand = receivedHands.get(nextPlayer.sessionId) ?? [];

      return nextHand.some(
        (candidate) =>
          candidate.left === tile.left ||
          candidate.right === tile.left ||
          candidate.left === tile.right ||
          candidate.right === tile.right
      );
    });

    assert.ok(openingTile, "A connectable opening tile must exist");

    const nextPlayer = room.state.players.find(
      (player) =>
        player.seatIndex ===
        (room.state.players.find(
          (p) => p.sessionId === activePlayerId
        )!.seatIndex + 1) % 4
    )!;

    const nextClient = clients.find(
      (client) => client.sessionId === nextPlayer.sessionId
    )!;

    const nextHand = receivedHands.get(nextClient.sessionId)!;

    const movePromise = waitForMessage(activeClient, "move_played");

    activeClient.send("play_tile", {
      tileId: openingTile.id,
    });

    await movePromise;

    await waitForCondition(
      () => room.state.boardTiles.length === 1
    );

    // First tile has no parent attachment.
    const firstPublicTile = room.state.boardTiles[0];

    assert.strictEqual(firstPublicTile.id, openingTile.id);
    assert.ok(!firstPublicTile.attachment);

    // First tile must expose left and right ports.
    assert.deepStrictEqual(
      Array.from(room.state.openEnds).map((end) => end.portId).sort(),
      ["left", "right"]
    );

    // Find a matching tile from the next player's hand.
    const selectedEnd = Array.from(room.state.openEnds).find(
      (end) =>
        nextHand.some(
          (tile) =>
            tile.left === end.value || tile.right === end.value
        )
    )!;

    assert.ok(selectedEnd, "A matching open end must exist");

    const connectingTile = nextHand.find(
      (tile) =>
        tile.left === selectedEnd.value ||
        tile.right === selectedEnd.value
    )!;

    const expectedTilePortId =
      connectingTile.left === selectedEnd.value ? "left" : "right";

    const expectedFreePortId =
      expectedTilePortId === "left" ? "right" : "left";

    const secondMovePromise = waitForMessage(
      nextClient,
      "move_played"
    );

    nextClient.send("play_tile", {
      tileId: connectingTile.id,
      endId: selectedEnd.id,
    });

    await secondMovePromise;

    await waitForCondition(
      () => room.state.boardTiles.length === 2
    );

    const secondPublicTile = room.state.boardTiles.find(
      (tile) => tile.id === connectingTile.id
    )!;

    assert.ok(secondPublicTile.attachment);

    assert.strictEqual(
      secondPublicTile.attachment.parentTileId,
      openingTile.id
    );

    assert.strictEqual(
      secondPublicTile.attachment.parentPortId,
      selectedEnd.portId
    );

    assert.strictEqual(
      secondPublicTile.attachment.tilePortId,
      expectedTilePortId
    );

    // The newly created open end must expose the free tile port.
    const newOpenEnd = Array.from(room.state.openEnds).find(
      (end) => end.sourceTileId === connectingTile.id
    );

    assert.ok(newOpenEnd);
    assert.strictEqual(newOpenEnd.portId, expectedFreePortId);

    for (const client of clients) {
      await client.leave();
    }
  });
});

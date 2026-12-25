import assert from "assert";
import { ColyseusTestServer } from "@colyseus/testing";

import appConfig from "../src/app.config.js";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { Domino365Room } from "../src/rooms/Domino365Room.js";
import { getTestServer, readyUp, resetMockAuth } from "./testServer.js";

async function waitFor(condition: () => boolean, timeoutMs = 2500): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("Domino 365 Safe Game Start & Reconnect Tests", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;

  before(async () => {
    colyseus = await getTestServer();
  });

  afterEach(async () => {
    resetMockAuth();
    await colyseus.cleanup();
  });

  it("4 players Online -> game starts only after the last one is ready", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
    const clients = [];

    for (let i = 0; i < 4; i++) {
      clients.push(
        await colyseus.connectTo(room, {
          name: `Player ${i + 1}`,
        })
      );
    }

    let lastPayload: any = null;
    clients[3].onMessage("waiting_room_updated", (data: any) => { lastPayload = data; });
    readyUp(clients.slice(0, 3));
    readyUp(clients.slice(0, 1)); // pressing twice must not count twice
    await waitFor(() => room.state.players.filter((p) => p.ready).length === 3);
    await waitFor(() => lastPayload?.players.filter((p: any) => p.ready).length === 3);
    await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(room.state.status, "waiting");

    readyUp(clients.slice(3));
    await waitFor(() => room.state.status === "playing");

    assert.strictEqual(room.state.status, "playing");
    assert.ok(
      room.state.players.every((p) => !p.ready),
      "ready must be cleared so the next round waits for everyone again"
    );
    assert.strictEqual(room.state.players.length, 4);
    assert.ok(room.state.players.every((p) => p.connected === true));
    assert.strictEqual(room.state.roundNumber, 1);
    assert.ok(room.state.currentPlayerId.length > 0);

    for (const c of clients) {
      await c.leave();
    }
  });

  it("3 Online + 1 Offline -> game DOES NOT start while 1 player is disconnected", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});

    const client1 = await colyseus.connectTo(room, { name: "Player 1" });
    const client2 = await colyseus.connectTo(room, { name: "Player 2" });
    const client3 = await colyseus.connectTo(room, { name: "Player 3" });

    await waitFor(() => room.state.players.length === 3);

    // Player 2 internet bağlantısını gözlənilmədən itirir (unconsented drop)
    await client2.leave(false);
    await waitFor(() => room.state.players[1].connected === false);

    assert.strictEqual(room.state.players[1].connected, false);
    assert.strictEqual(room.state.status, "waiting");

    // 4-cü oyunçu otağa qoşulur
    const client4 = await colyseus.connectTo(room, { name: "Player 4" });
    await waitFor(() => room.state.players.length === 4);

    readyUp([client1, client3, client4]);
    await waitFor(() => room.state.players.filter((p) => p.ready).length === 3);

    // Otaqda 4 oyunçu var, amma 1-i Offline-dır
    assert.strictEqual(room.state.players.length, 4);
    assert.strictEqual(room.state.players[1].connected, false);

    // Qısa gözləyirik ki, səhvən başlama baş verməsin
    await new Promise((r) => setTimeout(r, 100));

    // OYUN BAŞLAMAMALIDIR!
    assert.strictEqual(
      room.state.status,
      "waiting",
      "Game must remain in waiting status when at least one player is offline"
    );
    assert.strictEqual(room.state.currentPlayerId, "");

    await client1.leave();
    await client3.leave();
    await client4.leave();
  });

  it("Offline player reconnects -> game starts when all 4 are connected and ready", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});

    const client1 = await colyseus.connectTo(room, { name: "Player 1" });
    const client2 = await colyseus.connectTo(room, { name: "Player 2" });
    const client3 = await colyseus.connectTo(room, { name: "Player 3" });

    await waitFor(() => room.state.players.length === 3);

    // Player 2 is ready before losing the connection and must stay ready.
    readyUp([client2]);
    await waitFor(() => room.state.players[1].ready);
    const client2ReconToken = client2.reconnectionToken;

    // Player 2 disconnects unexpectedly
    await client2.leave(false);
    await waitFor(() => room.state.players[1].connected === false);

    // Player 4 joins
    const client4 = await colyseus.connectTo(room, { name: "Player 4" });
    await waitFor(() => room.state.players.length === 4);

    readyUp([client1, client3, client4]);
    await waitFor(() => room.state.players.every((p) => p.ready));
    assert.strictEqual(room.state.status, "waiting");

    // Player 2 reconnects within 30s window using Colyseus reconnect token
    const reconnectedClient2 = await colyseus.sdk.reconnect(client2ReconToken);

    // İndi bütün 4 oyunçu da Online və hazırdır -> oyun başlamalıdır!
    await waitFor(() => room.state.status === "playing");

    assert.strictEqual(room.state.status, "playing");
    assert.strictEqual(reconnectedClient2.sessionId, room.state.players[1].sessionId);
    assert.ok(room.state.players.every((p) => p.connected === true));
    assert.strictEqual(room.state.roundNumber, 1);
    assert.ok(room.state.currentPlayerId.length > 0);

    await client1.leave();
    await reconnectedClient2.leave();
    await client3.leave();
    await client4.leave();
  });

  it("Offline player reconnect timeout -> existing onLeave behavior is preserved", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});

    const client1 = await colyseus.connectTo(room, { name: "Player 1" });
    const client2 = await colyseus.connectTo(room, { name: "Player 2" });
    const client3 = await colyseus.connectTo(room, { name: "Player 3" });

    await waitFor(() => room.state.players.length === 3);

    const client2ReconToken = client2.reconnectionToken;

    // Player 2 drops
    await client2.leave(false);
    await waitFor(() => room.state.players[1].connected === false);

    // 30 saniyəlik taymerin bitməsini simulyasiya edirik (deferred reject)
    const reconEntries = Object.values((room as any)._reconnections || {}) as any[];
    const reconEntry = reconEntries.find((entry) => entry[0] === client2.sessionId);
    const reconDeferred = reconEntry?.[1];
    assert.ok(reconDeferred, "Reconnection deferred must exist");
    reconDeferred.reject(false);

    // onLeave işə düşməli, oyunçu silinməli və qalan oyunçuların seatIndex-i 0..1 olmalıdır
    await waitFor(() => room.state.players.length === 2);

    assert.strictEqual(room.state.players.length, 2);
    assert.strictEqual(room.state.players[0].name, "Player 1");
    assert.strictEqual(room.state.players[0].seatIndex, 0);
    assert.strictEqual(room.state.players[1].name, "Player 3");
    assert.strictEqual(room.state.players[1].seatIndex, 1);
    assert.strictEqual(room.state.status, "waiting");

    await client1.leave();
    await client3.leave();
  });

  it("startGame() cannot be called twice or when game is already playing", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
    const r = room as unknown as Domino365Room;
    const clients = [];

    for (let i = 0; i < 4; i++) {
      clients.push(await colyseus.connectTo(room, { name: `P${i + 1}` }));
    }

    readyUp(clients);
    await waitFor(() => room.state.status === "playing");
    assert.strictEqual(room.state.status, "playing");

    const originalGame = (r as any).game;
    assert.ok(originalGame !== null);

    // Təkrar startGame çağırışı heç nəyi dəyişməməlidir
    (r as any).startGame();

    assert.strictEqual((r as any).game, originalGame, "Game reference must remain identical");
    assert.strictEqual(room.state.status, "playing");

    for (const c of clients) {
      await c.leave();
    }
  });

  it("get_waiting_room message returns actual waiting room presence directly to requester", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});

    const client1 = await colyseus.connectTo(room, { name: "Player 1" });
    const client2 = await colyseus.connectTo(room, { name: "Player 2" });

    await waitFor(() => room.state.players.length === 2);

    let receivedData: any = null;
    client2.onMessage("waiting_room_updated", (data) => {
      receivedData = data;
    });

    client2.send("get_waiting_room");

    await waitFor(() => receivedData !== null);

    assert.strictEqual(receivedData.playerCount, 2);
    assert.strictEqual(receivedData.players.length, 2);
    assert.strictEqual(receivedData.players[0].name, "Player 1");
    assert.strictEqual(receivedData.players[1].name, "Player 2");
    assert.strictEqual(receivedData.players[1].sessionId, client2.sessionId);

    await client1.leave();
    await client2.leave();
  });

  describe("start countdown", () => {
    let previous: string | undefined;
    beforeEach(() => {
      previous = process.env.DOMINO365_START_COUNTDOWN_MS;
      process.env.DOMINO365_START_COUNTDOWN_MS = "400";
    });
    afterEach(() => { process.env.DOMINO365_START_COUNTDOWN_MS = previous; });

    async function readyRoom() {
      const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
      const clients: any[] = [];
      const updates: any[] = [];
      for (let i = 0; i < 4; i++) clients.push(await colyseus.connectTo(room, { name: `P${i + 1}` }));
      clients[0].onMessage("waiting_room_updated", (data: any) => updates.push(data));
      const last = () => updates[updates.length - 1];
      readyUp(clients);
      await waitFor(() => typeof last()?.startsInMs === "number");
      return { room, clients, last };
    }

    it("lasts five seconds by default", async () => {
      delete process.env.DOMINO365_START_COUNTDOWN_MS;
      const { room, clients, last } = await readyRoom();
      assert.ok(last().startsInMs > 4500 && last().startsInMs <= 5000);
      assert.strictEqual(room.state.status, "waiting");
      for (const client of clients) await client.leave();
    });

    it("starts the game only when the countdown is over", async () => {
      const { room, clients, last } = await readyRoom();
      assert.ok(last().startsInMs > 0 && last().startsInMs <= 400);
      await new Promise((r) => setTimeout(r, 150));
      assert.strictEqual(room.state.status, "waiting");
      await waitFor(() => room.state.status === "playing");
      for (const client of clients) await client.leave();
    });

    it("is cancelled when a player leaves and needs the new player to be ready", async () => {
      const { room, clients, last } = await readyRoom();
      await clients[3].leave();
      await waitFor(() => last().startsInMs === null && last().playerCount === 3);
      const replacement = await colyseus.connectTo(room, { name: "New" });
      await new Promise((r) => setTimeout(r, 600));
      assert.strictEqual(room.state.status, "waiting");
      readyUp([replacement]);
      await waitFor(() => room.state.status === "playing");
      for (const client of [...clients.slice(0, 3), replacement]) await client.leave();
    });

    it("is cancelled by a dropped connection and restarts on reconnect", async () => {
      const { room, clients, last } = await readyRoom();
      const token = clients[1].reconnectionToken;
      await clients[1].leave(false);
      await waitFor(() => last().startsInMs === null);
      await new Promise((r) => setTimeout(r, 600));
      assert.strictEqual(room.state.status, "waiting");
      const back = await colyseus.sdk.reconnect(token);
      await waitFor(() => typeof last().startsInMs === "number");
      assert.strictEqual(room.state.status, "waiting");
      await waitFor(() => room.state.status === "playing");
      for (const client of [clients[0], back, clients[2], clients[3]]) await client.leave();
    });
  });

  describe("ready deadline", () => {
    let previous: string | undefined;
    beforeEach(() => {
      previous = process.env.DOMINO365_READY_TIMEOUT_MS;
      process.env.DOMINO365_READY_TIMEOUT_MS = "400";
    });
    afterEach(() => {
      if (previous === undefined) delete process.env.DOMINO365_READY_TIMEOUT_MS;
      else process.env.DOMINO365_READY_TIMEOUT_MS = previous;
    });

    async function roomWith(count: number) {
      const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
      const clients: any[] = [];
      const updates: any[] = [];
      for (let i = 0; i < count; i++) {
        const client: any = await colyseus.connectTo(room, { name: `P${i + 1}` });
        client.removed = 0;
        client.closeCodes = [];
        client.onMessage("removed_not_ready", () => client.removed++);
        client.onLeave((code: number) => client.closeCodes.push(code));
        clients.push(client);
      }
      clients[0].onMessage("waiting_room_updated", (data: any) => updates.push(data));
      return { room, clients, last: () => updates[updates.length - 1] };
    }

    it("is 30 seconds by default and announced once the room is full", async () => {
      delete process.env.DOMINO365_READY_TIMEOUT_MS;
      const { room, clients, last } = await roomWith(4);
      clients[0].send("get_waiting_room");
      await waitFor(() => last()?.playerCount === 4);
      assert.ok(last().readyDeadlineInMs > 29_000 && last().readyDeadlineInMs <= 30_000);
      for (const client of clients) await client.leave();
    });

    it("does not run while seats are empty", async () => {
      const { room, clients } = await roomWith(3);
      await new Promise((r) => setTimeout(r, 700));
      assert.strictEqual(room.state.players.length, 3);
      for (const client of clients) await client.leave();
    });

    it("removes only the players who are not ready and tells them why", async () => {
      const { room, clients, last } = await roomWith(4);
      readyUp(clients.slice(0, 2));
      await waitFor(() => room.state.players.length === 2);
      await waitFor(() => clients[2].closeCodes.length === 1 && clients[3].closeCodes.length === 1);
      assert.deepStrictEqual(clients.map((client) => client.removed), [0, 0, 1, 1]);
      assert.strictEqual(clients[2].closeCodes[0], 4000, "consented, so the app does not reconnect");
      assert.deepStrictEqual(
        room.state.players.map((p) => p.sessionId),
        clients.slice(0, 2).map((client) => client.sessionId)
      );
      await waitFor(() => last().playerCount === 2 && last().readyDeadlineInMs === null);

      // The freed seats can be taken and the game still starts.
      const replacements = [
        await colyseus.connectTo(room, { name: "N1" }),
        await colyseus.connectTo(room, { name: "N2" }),
      ];
      readyUp(replacements);
      await waitFor(() => room.state.status === "playing");
      for (const client of [...clients.slice(0, 2), ...replacements]) await client.leave();
    });

    it("never removes anyone once the game has started", async () => {
      const { room, clients } = await roomWith(4);
      readyUp(clients);
      await waitFor(() => room.state.status === "playing");
      await new Promise((r) => setTimeout(r, 700));
      assert.strictEqual(room.state.status, "playing");
      assert.strictEqual(room.clients.length, 4);
      for (const client of clients) await client.leave();
    });
  });
});

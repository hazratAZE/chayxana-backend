import assert from "assert";
import type { ColyseusTestServer } from "@colyseus/testing";
import appConfig from "../src/app.config.js";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import type { Domino365PublicRoomListing } from "../src/rooms/Domino365RoomListing.js";
import { getTestServer, readyUp } from "./testServer.js";

describe("Domino 365 public room listing", () => {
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

  async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > timeoutMs) {
        throw new Error("Timed out waiting for Domino 365 listing update");
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async function connectLobby() {
    const room = await colyseus.sdk.joinOrCreate("domino365-lobby");
    let latest: Domino365PublicRoomListing[] | undefined;
    room.onMessage("rooms", (rooms: Domino365PublicRoomListing[]) => {
      latest = rooms;
    });
    return {
      room,
      latest: () => latest,
      waitForRooms: async (
        predicate: (rooms: Domino365PublicRoomListing[]) => boolean
      ) => {
        await waitFor(() => latest !== undefined && predicate(latest));
        return latest!;
      },
    };
  }

  it("publishes new rooms with four seats, allowed stake, and only public fields", async () => {
    const lobby = await connectLobby();
    const creator = await colyseus.sdk.create<Domino365RoomState>("domino365", { stake: 100 });
    await creator.waitForInitialState();
    const room = colyseus.getRoomById<Domino365RoomState>(creator.roomId);
    const listings = await lobby.waitForRooms((items) =>
      items.some((item) => item.roomId === room.roomId && item.players === 1)
    );
    const listing = listings.find((item) => item.roomId === room.roomId)!;

    assert.deepStrictEqual(listing, {
      roomId: room.roomId,
      roomType: "domino365",
      players: 1,
      maxPlayers: 4,
      stake: 100,
      status: "waiting",
      joinable: true,
    });
    assert.deepStrictEqual(
      Object.keys(listing).sort(),
      ["joinable", "maxPlayers", "players", "roomId", "roomType", "stake", "status"]
    );
    assert.strictEqual(room.maxClients, 4);
    assert.strictEqual(room.metadata.stake, 100);
    await creator.leave();
  });

  it("defaults clients without a stake option to the existing free-room value", async () => {
    const lobby = await connectLobby();
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
    const listings = await lobby.waitForRooms((items) =>
      items.some((item) => item.roomId === room.roomId)
    );
    assert.strictEqual(listings.find((item) => item.roomId === room.roomId)?.stake, 0);
  });

  it("rejects a stake outside the existing Domino room choices", async () => {
    await assert.rejects(
      () => colyseus.createRoom<Domino365RoomState>("domino365", { stake: 999 }),
      /Invalid Domino 365 stake/
    );
  });

  it("updates occupied count on joins, leaves, and reconnection without duplicate seats", async () => {
    const lobby = await connectLobby();
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 250 });
    await lobby.waitForRooms((items) =>
      items.some((item) => item.roomId === room.roomId && item.players === 0)
    );

    const first = await colyseus.connectTo(room);
    await lobby.waitForRooms((items) =>
      items.some((item) => item.roomId === room.roomId && item.players === 1)
    );
    const second = await colyseus.connectTo(room);
    await lobby.waitForRooms((items) =>
      items.some((item) => item.roomId === room.roomId && item.players === 2)
    );

    const token = second.reconnectionToken;
    await second.leave(false);
    await waitFor(() => room.state.players.length === 2 && !room.state.players[1].connected);
    let listings = await lobby.waitForRooms((items) =>
      items.some((item) => item.roomId === room.roomId && item.players === 2)
    );
    assert.strictEqual(listings.find((item) => item.roomId === room.roomId)?.players, 2);

    const reconnected = await colyseus.sdk.reconnect(token);
    await waitFor(() => room.state.players.length === 2 && room.state.players[1].connected);
    listings = await lobby.waitForRooms((items) =>
      items.some((item) => item.roomId === room.roomId && item.players === 2)
    );
    assert.strictEqual(listings.find((item) => item.roomId === room.roomId)?.players, 2);

    await first.leave();
    await reconnected.leave();
  });

  it("removes full/game-started rooms from the public listing", async () => {
    const lobby = await connectLobby();
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 500 });
    await lobby.waitForRooms((items) => items.some((item) => item.roomId === room.roomId));

    const clients = [];
    for (let i = 0; i < 4; i++) clients.push(await colyseus.connectTo(room));
    assert.strictEqual(room.state.status, "waiting");
    assert.strictEqual(room.state.players.length, 4);
    await lobby.waitForRooms((items) => !items.some((item) => item.roomId === room.roomId));
    await Promise.all(clients.map((client) => client.leave()));
  });

  it("removes disposed rooms and excludes other room types and bots", async () => {
    const lobby = await connectLobby();
    await colyseus.createRoom("domino", {});
    await colyseus.createRoom("domino365-bots", {});
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 1000 });
    await lobby.waitForRooms((items) => items.some((item) => item.roomId === room.roomId));

    let listings = lobby.latest() ?? [];
    assert.deepStrictEqual(listings.map((item) => item.roomId), [room.roomId]);
    assert.deepStrictEqual(listings.map((item) => item.roomType), ["domino365"]);

    await room.disconnect();
    listings = await lobby.waitForRooms((items) =>
      !items.some((item) => item.roomId === room.roomId)
    );
    assert.deepStrictEqual(listings, []);
  });


  it("answers get_rooms with an up-to-date snapshot including rooms created before lobby join", async () => {
    const eligible = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    await colyseus.createRoom("domino", {});
    await colyseus.createRoom("domino365-bots", {});
    const full = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 500 });
    for (let i = 0; i < 4; i++) await colyseus.connectTo(full);

    const lobby = await colyseus.sdk.joinOrCreate("domino365-lobby");
    const received: Domino365PublicRoomListing[][] = [];
    lobby.onMessage("rooms", (rooms: Domino365PublicRoomListing[]) => received.push(rooms));
    const beforeFirstRequest = received.length;
    lobby.send("get_rooms");
    await waitFor(() => received.length > beforeFirstRequest);
    const first = received[received.length - 1];
    assert.deepStrictEqual(first, [{
      roomId: eligible.roomId,
      roomType: "domino365",
      players: 0,
      maxPlayers: 4,
      stake: 100,
      status: "waiting",
      joinable: true,
    }]);

    const beforeSecondRequest = received.length;
    lobby.send("get_rooms");
    await waitFor(() => received.length > beforeSecondRequest);
    assert.deepStrictEqual(received[received.length - 1], first);
    await lobby.leave();
    await eligible.disconnect();
    await full.disconnect();
  });

  it("keeps real-time create, fill, and dispose updates after get_rooms", async () => {
    const lobby = await colyseus.sdk.joinOrCreate("domino365-lobby");
    const received: Domino365PublicRoomListing[][] = [];
    lobby.onMessage("rooms", (rooms: Domino365PublicRoomListing[]) => received.push(rooms));
    const beforeRequest = received.length;
    lobby.send("get_rooms");
    await waitFor(() => received.length > beforeRequest);

    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 1000 });
    await waitFor(() => received.some((items) => items.some((item) => item.roomId === room.roomId)));
    const players = [];
    for (let i = 0; i < 4; i++) players.push(await colyseus.connectTo(room));
    await waitFor(() => received.some((items) => !items.some((item) => item.roomId === room.roomId)));
    assert.strictEqual(room.state.players.length, 4);
    readyUp(players);
    await waitFor(() => room.state.status === "playing");

    await room.disconnect();

    const disposable = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    await waitFor(() => received.some((items) => items.some((item) => item.roomId === disposable.roomId)));
    await disposable.disconnect();
    await waitFor(() => received.some((items) => !items.some((item) => item.roomId === disposable.roomId)));
    await lobby.leave();
  });
});

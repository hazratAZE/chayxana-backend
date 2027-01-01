import assert from "node:assert/strict";
import type { ColyseusTestServer } from "@colyseus/testing";
import { matchMaker } from "colyseus";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { getTestServer, resetMockAuth, resetMockLedger } from "./testServer.js";

describe("Domino 365 friend invites", () => {
  let colyseus: ColyseusTestServer<any>;
  before(async () => { colyseus = await getTestServer(); resetMockAuth(); });
  beforeEach(async () => { await colyseus.cleanup(); resetMockLedger(); });
  after(() => colyseus.cleanup());

  const join = (room: any, name: string) =>
    colyseus.sdk.joinById(room.roomId, { token: `mock-token-${name}` });
  const invite = (room: any, from: string, to: string) =>
    matchMaker.remoteRoomCall(room.roomId, "holdSeatForInvite", [`uid-${from}`, `uid-${to}`]);
  const names = (room: any) => room.state.players.map((player: any) => (player.isBot ? "bot" : player.uid));

  async function ownerRoom(bots: number) {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    await join(room, "owner");
    for (let i = 0; i < bots; i++) (room as any).addOneAutoBot();
    return room;
  }

  it("a bot gives its seat to the invited friend in a full room", async () => {
    const room = await ownerRoom(3);
    await assert.rejects(() => join(room, "friend"), /locked/);
    assert.deepEqual(await invite(room, "owner", "friend"), { ok: true, stake: 100, game: "domino365", seats: 4 });
    assert.deepEqual(names(room), ["uid-owner", "bot", "bot"]);
    await join(room, "friend");
    assert.deepEqual(names(room), ["uid-owner", "bot", "bot", "uid-friend"]);
    assert.deepEqual(room.state.players.map((player) => player.teamId), ["A", "B", "A", "B"]);
  });

  it("neither bots nor strangers take the held seat, and it is not listed", async () => {
    const room = await ownerRoom(2);
    await invite(room, "owner", "friend");
    (room as any).addOneAutoBot();
    assert.equal(room.state.players.length, 3);
    await assert.rejects(() => join(room, "stranger"), /Room is full/);
    await (room as any).syncPublicListing();
    assert.equal((room as any).metadata.joinable, false);
    await join(room, "friend");
    assert.equal(room.state.players.length, 4);
  });

  it("more friends than seats can be invited; the first ones get in", async () => {
    const room = await ownerRoom(0);
    for (const name of ["f1", "f2", "f3", "f4"]) assert.equal((await invite(room, "owner", name)).ok, true);
    for (const name of ["f4", "f3", "f2"]) await join(room, name);
    await assert.rejects(() => join(room, "f1"), /full|locked/);
  });

  it("bots return when the hold expires", async () => {
    const room = await ownerRoom(2);
    const internal = room as any;
    const original = internal.clock.setTimeout.bind(internal.clock);
    let expire: (() => void) | undefined;
    internal.clock.setTimeout = (callback: () => void, delay: number) => {
      if (delay === 60_000) { expire = callback; return { clear() {} }; }
      return original(callback, delay);
    };
    await invite(room, "owner", "friend");
    assert.equal(internal.canAutoFillBot(), false);
    expire!();
    assert.equal(internal.canAutoFillBot(), true);
    internal.clock.setTimeout = original;
  });

  it("refuses outsiders, players already inside, full and started rooms", async () => {
    const room = await ownerRoom(0);
    assert.deepEqual(await invite(room, "stranger", "friend"), { ok: false, reason: "room_closed" });
    await join(room, "b");
    assert.deepEqual(await invite(room, "owner", "b"), { ok: false, reason: "already_in_room" });
    await join(room, "c");
    await join(room, "d");
    assert.deepEqual(await invite(room, "owner", "friend"), { ok: false, reason: "room_full" });
    room.state.status = "playing";
    assert.deepEqual(await invite(room, "owner", "friend"), { ok: false, reason: "room_closed" });
    room.state.status = "waiting";
  });
});

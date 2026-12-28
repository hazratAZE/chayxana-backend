import assert from "node:assert/strict";
import type { ColyseusTestServer } from "@colyseus/testing";
import { matchMaker } from "colyseus";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { getTestServer, resetMockAuth, resetMockLedger } from "./testServer.js";

describe("Domino 365 gifts at the table", () => {
  let colyseus: ColyseusTestServer<any>;
  before(async () => { colyseus = await getTestServer(); resetMockAuth(); });
  beforeEach(async () => { await colyseus.cleanup(); resetMockLedger(); });
  after(() => colyseus.cleanup());

  const join = (room: any, name: string) =>
    colyseus.sdk.joinById(room.roomId, { token: `mock-token-${name}` });

  it("only knows the real players of the room", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
    await join(room, "a");
    await join(room, "b");
    (room as any).addOneAutoBot();
    const seatsBoth = (first: string, second: string) =>
      matchMaker.remoteRoomCall(room.roomId, "seatsBoth", [first, second]);
    assert.equal(await seatsBoth("uid-a", "uid-b"), true);
    assert.equal(await seatsBoth("uid-a", "uid-stranger"), false);
    assert.equal(await seatsBoth("uid-stranger", "uid-a"), false);
    // A bot has no account, whatever is sent for it.
    assert.equal(await seatsBoth("uid-a", ""), false);
    assert.equal(await seatsBoth("uid-a", room.state.players[2].playerId), false);
  });

  it("shows a gift to everybody at the table", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", {});
    const clients = [await join(room, "a"), await join(room, "b"), await join(room, "c")];
    const messages = clients.map((client) => new Promise((resolve) => client.onMessage("gift_sent", resolve)));
    await matchMaker.remoteRoomCall(room.roomId, "showGift", ["uid-a", "uid-c", "flower"]);
    for (const message of await Promise.all(messages)) {
      assert.deepEqual(message, {
        fromPlayerId: clients[0].sessionId, toPlayerId: clients[2].sessionId, giftId: "flower",
      });
    }
  });
});

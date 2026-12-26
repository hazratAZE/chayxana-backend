import assert from "node:assert/strict";
import type { ColyseusTestServer } from "@colyseus/testing";
import { Domino365RoomState } from "../src/rooms/schema/Domino365RoomState.js";
import { setStakeLedger } from "../src/services/roomStakes.js";
import {
  getTestServer,
  readyUp,
  resetMockAuth,
  resetMockLedger,
  testBalances,
} from "./testServer.js";

describe("Domino 365 room stakes", () => {
  let colyseus: ColyseusTestServer<any>;

  before(async () => {
    colyseus = await getTestServer();
    resetMockAuth();
  });
  beforeEach(async () => {
    await colyseus.cleanup();
    resetMockLedger();
  });
  after(async () => {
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
  const join = (room: any, name: string) =>
    colyseus.sdk.joinById(room.roomId, { token: `mock-token-${name}` });

  it("charges the creator and every player who joins", async () => {
    testBalances.set("uid-owner", 250);
    testBalances.set("uid-guest", 300);
    const owner = await colyseus.sdk.create("domino365", {
      stake: 250,
      token: "mock-token-owner",
    });
    await join(owner, "guest");
    assert.equal(testBalances.get("uid-owner"), 0);
    assert.equal(testBalances.get("uid-guest"), 50);
  });

  it("rejects creating or joining without enough balance and takes nothing", async () => {
    testBalances.set("uid-poor", 249);
    await assert.rejects(
      () => colyseus.sdk.create("domino365", { stake: 250, token: "mock-token-poor" }),
      /INSUFFICIENT_BALANCE/,
    );
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 250 });
    await assert.rejects(() => join(room, "poor"), /INSUFFICIENT_BALANCE/);
    assert.equal(testBalances.get("uid-poor"), 249);
    assert.equal(room.state.players.length, 0);
  });

  it("refunds a player who leaves before the game starts", async () => {
    testBalances.set("uid-owner", 250);
    testBalances.set("uid-leaver", 250);
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    await join(room, "owner");
    const leaver = await join(room, "leaver");
    assert.equal(testBalances.get("uid-leaver"), 150);
    await leaver.leave();
    await waitFor(() => testBalances.get("uid-leaver") === 250);
    assert.equal(testBalances.get("uid-owner"), 150);
  });

  it("keeps the stake once the game has started", async () => {
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    const clients = [];
    for (const name of ["a", "b", "c", "d"]) {
      testBalances.set(`uid-${name}`, 100);
      clients.push(await join(room, name));
    }
    readyUp(clients);
    await waitFor(() => room.state.status === "playing");
    await clients[0].leave();
    await waitFor(() => room.state.status === "abandoned");
    assert.equal(testBalances.get("uid-a"), 0);
  });

  it("does not charge the same user twice for parallel joins to one room", async () => {
    const charged: string[] = [];
    setStakeLedger({
      charge: async ({ uid }) => {
        charged.push(uid);
        await new Promise((resolve) => setTimeout(resolve, 100));
      },
      refund: async () => true,
    });
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    const results = await Promise.allSettled([join(room, "same"), join(room, "same")]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.deepEqual(charged, ["uid-same"]);
    assert.equal(room.state.players.length, 1);
  });

  it("refunds when the outcome of a charge is unknown", async () => {
    const refunded: string[] = [];
    setStakeLedger({
      charge: async () => { throw new Error("deadline exceeded"); },
      refund: async ({ uid }) => { refunded.push(uid); return true; },
    });
    const room = await colyseus.createRoom<Domino365RoomState>("domino365", { stake: 100 });
    await assert.rejects(() => join(room, "unlucky"), /Stake could not be charged/);
    assert.deepEqual(refunded, ["uid-unlucky"]);
  });
});

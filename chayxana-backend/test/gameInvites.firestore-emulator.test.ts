import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import type { InviteSeatResult } from "../src/rooms/Domino365RoomListing.js";
import { friendshipPairKey } from "../src/services/friendRequestNotifications.js";
import { GameInviteError, sendGameInvite } from "../src/services/gameInvites.js";

const isLocalEmulator = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(
  process.env.FIRESTORE_EMULATOR_HOST ?? "",
);

(isLocalEmulator ? describe : describe.skip)("game invites (Firestore emulator)", () => {
  let app: App;
  let firestore: Firestore;
  let alice: string;
  let bob: string;
  let sent: any[];
  let seat: InviteSeatResult;
  let sendError: Error | undefined;

  before(() => {
    app = initializeApp({ projectId: "demo-game-invites" }, `game-invites-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));
  beforeEach(async () => {
    alice = `alice-${randomUUID()}`;
    bob = `bob-${randomUUID()}`;
    sent = [];
    seat = { ok: true, stake: 250 };
    sendError = undefined;
    await firestore.doc(`userDirectory/${alice}`).set({ displayName: "Aysel" });
    await device({});
    await friendship("accepted");
  });

  const friendship = (status: string) =>
    firestore.collection("friendships").doc(friendshipPairKey(alice, bob)).set({ status });
  const device = (preferences: object) => firestore.doc(`userPushTokens/${bob}/fcmDevices/phone`)
    .set({ uid: bob, fcm_token: "token-phone", updatedAt: Timestamp.now(), ...preferences });
  const messaging: any = {
    async sendEachForMulticast(message: any) {
      if (sendError) throw sendError;
      sent.push(message);
      const responses = message.tokens.map(() => ({ success: true }));
      return { responses, successCount: responses.length, failureCount: 0 };
    },
  };
  const invite = (roomId = "room1") =>
    sendGameInvite({ senderUid: alice, recipientUid: bob, roomId }, { firestore, messaging, holdSeat: async () => seat });
  const stored = () => firestore.doc(`gameInvites/${bob}/received/${alice}`).get();
  const refused = (reason: string) => (error: unknown) =>
    error instanceof GameInviteError && error.reason === reason;

  it("saves the invite and pushes it once, even for concurrent calls", async () => {
    const results = await Promise.allSettled([invite(), invite(), invite()]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const saved = (await stored()).data()!;
    assert.ok(saved.createdAt instanceof Timestamp);
    delete saved.createdAt;
    assert.deepEqual(saved, { senderUid: alice, senderName: "Aysel", roomId: "room1", stake: 250, game: "domino365", seats: 4 });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].notification.body, "Aysel sizi Domino 365 oyununa dəvət edir. Giriş: 250 Coin.");
    assert.deepEqual(sent[0].data, { type: "game_invite", senderUid: alice, roomId: "room1" });
  });

  it("declining does not let the sender push again at once", async () => {
    await invite();
    await (await stored()).ref.delete();
    await assert.rejects(invite(), refused("already_invited"));
    await assert.rejects(invite("room2"), refused("already_invited"));
    assert.equal(sent.length, 1);
  });

  it("only friends can be invited", async () => {
    await friendship("pending");
    await assert.rejects(invite(), refused("not_friends"));
    assert.equal((await stored()).exists, false);
  });

  it("a refused room leaves nothing behind and can be retried", async () => {
    seat = { ok: false, reason: "room_full" };
    await assert.rejects(invite(), refused("room_full"));
    assert.equal((await stored()).exists, false);
    seat = { ok: true, stake: 250 };
    await invite();
    assert.equal(sent.length, 1);
  });

  it("the invite is still delivered in the app when pushes are off or fail", async () => {
    await device({ friendInvites: false });
    await invite();
    assert.equal(sent.length, 0);
    assert.equal((await stored()).exists, true);
    sendError = new Error("FCM unavailable");
    await device({});
    await firestore.doc(`gameInviteNotifications/${bob}/senders/${alice}`).delete();
    await invite("room2");
    assert.equal((await stored()).get("roomId"), "room2");
  });
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import type { MulticastMessage } from "firebase-admin/messaging";
import { after, before, beforeEach, describe, it } from "mocha";
import {
  FriendRequestNotFoundError,
  friendshipPairKey,
  notifyFriendRequest,
} from "../src/services/friendRequestNotifications.js";
import type { PushMessaging } from "../src/services/pushDelivery.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isLocalEmulator = Boolean(emulatorHost && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost));
const emulatorDescribe = isLocalEmulator ? describe : describe.skip;

emulatorDescribe("friend request push (Firestore emulator)", () => {
  let app: App;
  let firestore: Firestore;
  let alice: string;
  let bob: string;
  let sent: MulticastMessage[];
  let sendError: Error | undefined;
  let staleTokens: string[];

  before(() => {
    app = initializeApp({ projectId: "demo-friend-requests" }, `friend-requests-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));

  beforeEach(async () => {
    alice = `alice-${randomUUID()}`;
    bob = `bob-${randomUUID()}`;
    sent = [];
    sendError = undefined;
    staleTokens = [];
    await firestore.doc(`userDirectory/${alice}`).set({ displayName: "Aysel" });
    await device("phone", {});
    await request("request-1");
  });

  const messaging = {
    async sendEachForMulticast(message: MulticastMessage) {
      if (sendError) throw sendError;
      sent.push(message);
      const responses = [
        ...message.tokens.map((id) => ({ id, code: "messaging/registration-token-not-registered" })),
        ...(message.fids ?? []).map((id) => ({ id, code: "messaging/installation-id-not-registered" })),
      ].map(({ id, code }) => staleTokens.includes(id)
        ? { success: false, error: { code } }
        : { success: true });
      const successCount = responses.filter((item) => item.success).length;
      return { responses, successCount, failureCount: responses.length - successCount } as any;
    },
  };
  const device = (id: string, preferences: object) =>
    firestore.doc(`userPushTokens/${bob}/fcmDevices/${id}`)
      .set({ uid: bob, fcm_token: `token-${id}`, updatedAt: Timestamp.now(), ...preferences });
  const request = (requestId: string, status = "pending", from = alice, to = bob) =>
    firestore.collection("friendships").doc(friendshipPairKey(alice, bob))
      .set({ requestId, status, requesterUid: from, recipientUid: to });
  const notify = (requesterUid = alice, recipientUid = bob) =>
    notifyFriendRequest({ requesterUid, recipientUid }, { firestore, messaging: messaging as unknown as PushMessaging });

  it("sends the sender's stored name, once even for concurrent calls", async () => {
    await Promise.all([notify(), notify(), notify()]);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].tokens, ["token-phone"]);
    assert.equal(sent[0].notification?.body, "Aysel sizə dostluq sorğusu göndərdi.");
    assert.deepEqual(sent[0].data, { type: "friend_request", requesterUid: alice });
  });

  it("skips devices with friend notifications off, ignoring the system switch", async () => {
    await device("off", { friendInvites: false });
    await device("system-off", { systemNotifications: false, friendInvites: true });
    await notify();
    assert.deepEqual([...sent[0].tokens].sort(), ["token-phone", "token-system-off"]);
  });

  it("sends nothing when every device switched it off", async () => {
    await device("phone", { friendInvites: false });
    await notify();
    assert.equal(sent.length, 0);
  });

  it("rejects missing, answered, and other people's requests", async () => {
    await assert.rejects(notify(bob, alice), FriendRequestNotFoundError);
    await assert.rejects(notify(alice, "nobody"), FriendRequestNotFoundError);
    await request("request-1", "accepted");
    await assert.rejects(notify(), FriendRequestNotFoundError);
    assert.equal(sent.length, 0);
  });

  it("limits resent requests to one push per hour", async () => {
    await notify();
    await request("request-2");
    await notify();
    assert.equal(sent.length, 1);
    await firestore.collection("friendRequestNotifications").doc(friendshipPairKey(alice, bob))
      .update({ sentAt: Timestamp.fromMillis(Date.now() - 61 * 60 * 1000) });
    await notify();
    assert.equal(sent.length, 2);
  });

  it("can be retried after a delivery error", async () => {
    sendError = new Error("FCM unavailable");
    await assert.rejects(notify(), /FCM unavailable/);
    sendError = undefined;
    await notify();
    assert.equal(sent.length, 1);
  });

  it("sends installation IDs as fids and removes only the unregistered one", async () => {
    const liveFid = "cLiveInstallationId_-1";
    const goneFid = "dGoneInstallationId_-2";
    await device("a-gone", { fcm_token: goneFid });
    await device("b-live", { fcm_token: liveFid });
    staleTokens = [goneFid];
    await notify();
    assert.deepEqual(sent[0].tokens, ["token-phone"]);
    assert.deepEqual([...(sent[0].fids ?? [])].sort(), [liveFid, goneFid].sort());
    const left = await firestore.collection(`userPushTokens/${bob}/fcmDevices`).get();
    assert.deepEqual(left.docs.map((item) => item.id).sort(), ["b-live", "phone"]);
  });

  it("removes registrations that FCM reports as gone", async () => {
    staleTokens = ["token-phone"];
    await notify();
    assert.equal((await firestore.doc(`userPushTokens/${bob}/fcmDevices/phone`).get()).exists, false);
  });
});

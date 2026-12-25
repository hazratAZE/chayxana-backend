import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import type { MulticastMessage } from "firebase-admin/messaging";
import { after, before, beforeEach, describe, it } from "mocha";
import { ChatMessageNotFoundError, notifyChatMessage } from "../src/services/chatMessageNotifications.js";
import { friendshipPairKey } from "../src/services/friendRequestNotifications.js";
import type { PushMessaging } from "../src/services/pushDelivery.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isLocalEmulator = Boolean(emulatorHost && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost));
const emulatorDescribe = isLocalEmulator ? describe : describe.skip;

emulatorDescribe("chat message push (Firestore emulator)", () => {
  let app: App;
  let firestore: Firestore;
  let alice: string;
  let bob: string;
  let pairKey: string;
  let sent: MulticastMessage[];

  before(() => {
    app = initializeApp({ projectId: "demo-chat-messages" }, `chat-messages-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));

  beforeEach(async () => {
    alice = `alice-${randomUUID()}`;
    bob = `bob-${randomUUID()}`;
    pairKey = friendshipPairKey(alice, bob);
    sent = [];
    await firestore.doc(`userDirectory/${alice}`).set({ displayName: "Aysel" });
    await firestore.doc(`userDirectory/${bob}`).set({ displayName: "Bob" });
    await firestore.collection("friendships").doc(pairKey).set({ status: "accepted" });
    for (const uid of [alice, bob]) {
      // Both switches off: chat messages must be delivered regardless.
      await firestore.doc(`userPushTokens/${uid}/fcmDevices/phone`).set({
        uid, fcm_token: `token-${uid}`, updatedAt: Timestamp.now(),
        systemNotifications: false, friendInvites: false,
      });
    }
    await save("m1", "Salam", 1000);
  });

  const messaging = {
    async sendEachForMulticast(message: MulticastMessage) {
      sent.push(message);
      return {
        responses: message.tokens.map(() => ({ success: true })),
        successCount: message.tokens.length,
        failureCount: 0,
      };
    },
  } as unknown as PushMessaging;
  const save = (id: string, text: string, millis: number, senderUid = alice) =>
    firestore.collection("chats").doc(pairKey).collection("messages").doc(id)
      .set({ senderUid, text, createdAt: Timestamp.fromMillis(millis) });
  const notify = (messageId: string, senderUid = alice, recipientUid = bob) =>
    notifyChatMessage({ senderUid, recipientUid, messageId }, { firestore, messaging });

  it("delivers to the recipient only, even with every switch off", async () => {
    await notify("m1");
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].tokens, [`token-${bob}`]);
    assert.deepEqual(sent[0].notification, { title: "Aysel", body: "Salam" });
    assert.deepEqual(sent[0].data, { type: "chat_message", senderUid: alice, pairKey });
    assert.equal(sent[0].android?.priority, "high");
  });

  it("pushes each message once, and every newer one", async () => {
    await Promise.all([notify("m1"), notify("m1"), notify("m1")]);
    await save("m2", "Necəsən?", 2000);
    await notify("m2");
    await notify("m1");
    assert.deepEqual(sent.map((message) => message.notification?.body), ["Salam", "Necəsən?"]);
  });

  it("tracks the two directions of a chat separately", async () => {
    await save("m2", "Yeni", 5000);
    await notify("m2");
    await save("reply", "Cavab", 3000, bob);
    await notify("reply", bob, alice);
    assert.deepEqual(sent[1].tokens, [`token-${alice}`]);
    assert.equal(sent[1].notification?.title, "Bob");
  });

  it("shortens long messages without splitting an emoji", async () => {
    await save("long", "😀".repeat(200), 2000);
    await notify("long");
    assert.equal(sent[0].notification?.body, `${"😀".repeat(150)}…`);
  });

  it("rejects unknown messages, other people's messages, and former friends", async () => {
    await assert.rejects(notify("missing"), ChatMessageNotFoundError);
    await assert.rejects(notify("m1", bob, alice), ChatMessageNotFoundError);
    await firestore.collection("friendships").doc(pairKey).set({ status: "removed" });
    await assert.rejects(notify("m1"), ChatMessageNotFoundError);
    assert.equal(sent.length, 0);
  });
});

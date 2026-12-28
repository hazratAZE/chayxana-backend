import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import type { MulticastMessage } from "firebase-admin/messaging";
import { after, before, beforeEach, describe, it } from "mocha";
import { friendshipPairKey } from "../src/services/friendRequestNotifications.js";
import { GiftError, sendGift, type GiftFailure, type GiftInput, type GiftTable } from "../src/services/gifts.js";
import type { PushMessaging } from "../src/services/pushDelivery.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isLocalEmulator = Boolean(emulatorHost && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost));
const emulatorDescribe = isLocalEmulator ? describe : describe.skip;

emulatorDescribe("gifts (Firestore emulator)", () => {
  let app: App;
  let firestore: Firestore;
  let alice: string;
  let bob: string;
  let pairKey: string;
  let sent: MulticastMessage[];

  before(() => {
    app = initializeApp({ projectId: "demo-gifts" }, `gifts-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));

  beforeEach(async () => {
    alice = `alice-${randomUUID()}`;
    bob = `bob-${randomUUID()}`;
    pairKey = friendshipPairKey(alice, bob);
    sent = [];
    await firestore.doc(`userDirectory/${alice}`).set({ displayName: "Aysel" });
    await firestore.collection("friendships").doc(pairKey).set({ status: "accepted" });
    await firestore.doc(`wallets/${alice}`).set({ coins: 100, diamonds: 12 });
    await firestore.doc(`userPushTokens/${bob}/fcmDevices/phone`)
      .set({ uid: bob, fcm_token: `token-${bob}`, updatedAt: Timestamp.now() });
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
  const send = (change: Partial<GiftInput> = {}, push = messaging) => sendGift(
    { senderUid: alice, recipientUid: bob, giftId: "heart", price: 5, messageId: "m1", ...change },
    { firestore, messaging: push },
  );
  const diamonds = async () => (await firestore.doc(`wallets/${alice}`).get()).get("diamonds");
  const messages = async () =>
    (await firestore.collection("chats").doc(pairKey).collection("messages").get()).docs;
  const received = async () => (await firestore.doc(`receivedGifts/${bob}`).get()).get("counts");
  const refused = (reason: GiftFailure) => (error: unknown) =>
    error instanceof GiftError && error.reason === reason;

  it("takes the diamonds, puts the gift into a new chat and tells the friend", async () => {
    await send();
    const wallet = await firestore.doc(`wallets/${alice}`).get();
    assert.equal(wallet.get("diamonds"), 7);
    assert.equal(wallet.get("coins"), 100);
    const debit = (await firestore.doc(`wallets/${alice}/transactions/gift-m1`).get()).data();
    assert.equal(debit?.type, "debit");
    assert.equal(debit?.currency, "diamonds");
    assert.equal(debit?.amount, 5);
    assert.equal(debit?.reason, "gift_sent");
    // Whoever deletes their account must not remain in the history of others.
    assert.ok(!JSON.stringify(debit).includes(bob));
    const [message] = await messages();
    assert.equal(message.id, "m1");
    assert.equal(message.get("giftId"), "heart");
    assert.equal(message.get("senderUid"), alice);
    const chat = (await firestore.collection("chats").doc(pairKey).get()).data();
    assert.deepEqual(chat?.memberUids, [alice, bob].sort());
    assert.equal(chat?.lastMessageId, "m1");
    assert.equal(chat?.lastMessageText, message.get("text"));
    assert.deepEqual(sent[0].tokens, [`token-${bob}`]);
    assert.deepEqual(sent[0].notification, { title: "Aysel", body: "Sizə hədiyyə göndərdi: 🎁 ❤️" });
  });

  it("keeps an existing chat", async () => {
    const createdAt = Timestamp.fromMillis(1000);
    await firestore.collection("chats").doc(pairKey)
      .set({ memberUids: [alice, bob].sort(), createdAt, lastMessageId: "old" });
    await send();
    const chat = await firestore.collection("chats").doc(pairKey).get();
    assert.equal(chat.get("createdAt").toMillis(), 1000);
    assert.equal(chat.get("lastMessageId"), "m1");
  });

  it("charges a repeated request once, even at the same moment", async () => {
    await Promise.all([send(), send(), send()]);
    await send();
    assert.equal(await diamonds(), 7);
    assert.equal((await messages()).length, 1);
    assert.equal(sent.length, 1);
    assert.deepEqual(await received(), { heart: 1 });
  });

  it("counts every kind of gift on the friend's profile", async () => {
    await send();
    await send({ messageId: "m2" });
    await send({ messageId: "m3", giftId: "candy", price: 2 });
    assert.deepEqual(await received(), { heart: 2, candy: 1 });
    const sums = await firestore.doc(`receivedGifts/${bob}`).get();
    assert.deepEqual([sums.get("total"), sums.get("value")], [3, 12]);
    assert.equal((await firestore.doc(`receivedGifts/${alice}`).get()).exists, false);
  });

  it("adds up gifts that were counted before the sums existed", async () => {
    await firestore.doc(`receivedGifts/${bob}`).set({ counts: { crown: 1, candy: 3 } });
    await send();
    const sums = await firestore.doc(`receivedGifts/${bob}`).get();
    assert.deepEqual([sums.get("total"), sums.get("value")], [5, 511]);
    assert.deepEqual(await received(), { crown: 1, candy: 3, heart: 1 });
  });

  it("never spends more diamonds than there are", async () => {
    const results = await Promise.allSettled(
      ["a", "b", "c", "d"].map((messageId) => send({ messageId })),
    );
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 2);
    assert.equal(await diamonds(), 2);
    assert.equal((await messages()).length, 2);
    await assert.rejects(send({ messageId: "e" }), refused("insufficient_diamonds"));
  });

  it("refuses strangers, unknown gifts, old prices and used message IDs for free", async () => {
    await assert.rejects(send({ giftId: "castle" }), refused("unknown_gift"));
    await assert.rejects(send({ price: 1 }), refused("price_changed"));
    await firestore.collection("chats").doc(pairKey).collection("messages").doc("used")
      .set({ senderUid: bob, text: "Salam" });
    await assert.rejects(send({ messageId: "used" }), refused("message_conflict"));
    await firestore.collection("friendships").doc(pairKey).set({ status: "removed" });
    await assert.rejects(send(), refused("not_friends"));
    await firestore.doc(`wallets/${alice}`).delete();
    await firestore.collection("friendships").doc(pairKey).set({ status: "accepted" });
    await assert.rejects(send(), refused("insufficient_diamonds"));
    assert.equal(sent.length, 0);
    assert.equal(await received(), undefined);
  });

  describe("at the game table", () => {
    let shown: string[][];
    let seated: boolean;
    const table = {
      seatsBoth: async () => seated,
      show: async (...gift: string[]) => { shown.push(gift); },
    };
    const sendAtTable = (change: Partial<GiftInput> = {}, at: GiftTable = table) => sendGift(
      { senderUid: alice, recipientUid: bob, giftId: "heart", price: 5, messageId: "t1", roomId: "room1", ...change },
      { firestore, messaging, table: at },
    );
    beforeEach(async () => {
      shown = [];
      seated = true;
      await firestore.collection("friendships").doc(pairKey).delete();
    });

    it("reaches a stranger, once, without a chat or a push", async () => {
      await Promise.all([sendAtTable(), sendAtTable()]);
      // The table is gone by now, but this gift was already paid for.
      seated = false;
      await sendAtTable();
      assert.equal(await diamonds(), 7);
      assert.deepEqual(await received(), { heart: 1 });
      assert.deepEqual(shown, [["room1", alice, bob, "heart"]]);
      assert.equal((await firestore.collection("chats").doc(pairKey).get()).exists, false);
      assert.equal(sent.length, 0);
    });

    it("costs nothing when somebody has left or is a bot", async () => {
      seated = false;
      await assert.rejects(sendAtTable(), refused("not_in_room"));
      assert.equal(await diamonds(), 12);
      assert.equal(await received(), undefined);
      assert.deepEqual(shown, []);
    });

    it("is refused in both directions after a block, for free", async () => {
      for (const id of [`${bob}_${alice}`, `${alice}_${bob}`]) {
        await firestore.doc(`blocks/${id}`).set({});
        await assert.rejects(sendAtTable(), refused("not_in_room"));
        await firestore.doc(`blocks/${id}`).delete();
      }
      assert.equal(await diamonds(), 12);
      await sendAtTable();
    });

    it("counts even when the table cannot show it any more", async () => {
      await sendAtTable({}, { ...table, show: async () => { throw new Error("room is gone"); } });
      assert.equal(await diamonds(), 7);
      assert.deepEqual(await received(), { heart: 1 });
    });
  });

  it("delivers the gift even when the push fails", async () => {
    await send({}, { sendEachForMulticast: async () => { throw new Error("FCM is down"); } } as unknown as PushMessaging);
    assert.equal(await diamonds(), 7);
    assert.equal((await messages()).length, 1);
  });
});

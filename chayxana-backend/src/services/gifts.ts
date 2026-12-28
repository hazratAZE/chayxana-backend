import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { notifyChatMessage } from "./chatMessageNotifications.js";
import { getFirebaseApp } from "./firebase.js";
import { friendshipPairKey } from "./friendRequestNotifications.js";
import type { PushMessaging } from "./pushDelivery.js";

/** Prices in diamonds. Keep in sync with lib/models/gift.dart in the app. */
export const GIFTS: ReadonlyMap<string, { emoji: string; price: number }> = new Map([
  ["candy", { emoji: "🍬", price: 2 }],
  ["heart", { emoji: "❤️", price: 5 }],
  ["tea", { emoji: "🍵", price: 8 }],
  ["flower", { emoji: "🌹", price: 10 }],
  ["cake", { emoji: "🎂", price: 20 }],
  ["teddy", { emoji: "🧸", price: 50 }],
  ["ring", { emoji: "💍", price: 150 }],
  ["crown", { emoji: "👑", price: 500 }],
]);

export type GiftFailure =
  | "unknown_gift"
  /** The app shows another price, so the player must not be charged. */
  | "price_changed"
  | "not_friends"
  | "insufficient_diamonds"
  /** The message ID already belongs to something else. */
  | "message_conflict";

export class GiftError extends Error {
  constructor(readonly reason: GiftFailure) {
    super(reason);
    this.name = "GiftError";
  }
}

export interface GiftInput {
  senderUid: string;
  recipientUid: string;
  giftId: string;
  /** The price the sender agreed to. */
  price: number;
  /** Chosen once by the app per gift, so that a retry is never charged twice. */
  messageId: string;
}

/**
 * Buys a gift for a friend: takes the diamonds and puts the gift into their
 * chat and onto the friend's profile, all or nothing. Clients cannot write such a message themselves, as
 * the Firestore rules reject the `giftId` field.
 */
export async function sendGift(
  input: GiftInput,
  dependencies: { firestore?: FirebaseFirestore.Firestore; messaging?: PushMessaging } = {},
): Promise<void> {
  const { senderUid, recipientUid, giftId, price, messageId } = input;
  const gift = GIFTS.get(giftId);
  if (!gift) throw new GiftError("unknown_gift");

  const firestore = dependencies.firestore ?? getFirestore(getFirebaseApp());
  const pairKey = friendshipPairKey(senderUid, recipientUid);
  const friendshipRef = firestore.collection("friendships").doc(pairKey);
  const chatRef = firestore.collection("chats").doc(pairKey);
  const messageRef = chatRef.collection("messages").doc(messageId);
  const walletRef = firestore.collection("wallets").doc(senderUid);
  const receivedRef = firestore.collection("receivedGifts").doc(recipientUid);
  const debitRef = walletRef.collection("transactions").doc(`gift-${messageId}`);

  await firestore.runTransaction(async (transaction) => {
    const [debit, message, friendship, wallet, chat] =
      await transaction.getAll(debitRef, messageRef, friendshipRef, walletRef, chatRef);
    if (debit.exists) {
      if (debit.get("giftId") === giftId && debit.get("recipientUid") === recipientUid) return;
      throw new GiftError("message_conflict");
    }
    if (message.exists) throw new GiftError("message_conflict");
    if (price !== gift.price) throw new GiftError("price_changed");
    if (friendship.get("status") !== "accepted") throw new GiftError("not_friends");
    const diamonds: unknown = wallet.get("diamonds") ?? 0;
    if (typeof diamonds !== "number" || !Number.isSafeInteger(diamonds) || diamonds < 0) {
      throw new Error("Wallet is not available for a gift");
    }
    if (diamonds < gift.price) throw new GiftError("insufficient_diamonds");

    const timestamp = FieldValue.serverTimestamp();
    // App versions without gifts show this text as an ordinary message.
    const text = `🎁 ${gift.emoji}`;
    transaction.update(walletRef, { diamonds: diamonds - gift.price, updatedAt: timestamp });
    transaction.create(debitRef, {
      type: "debit",
      currency: "diamonds",
      amount: gift.price,
      reason: "gift_sent",
      giftId,
      recipientUid,
      createdAt: timestamp,
    });
    transaction.create(messageRef, { senderUid, text, giftId, createdAt: timestamp });
    // Shown on the friend's profile, which every player may see.
    transaction.set(
      receivedRef,
      { counts: { [giftId]: FieldValue.increment(1) }, updatedAt: timestamp },
      { merge: true },
    );
    const preview = {
      updatedAt: timestamp,
      lastMessageId: messageId,
      lastMessageText: text,
      lastMessageAt: timestamp,
      lastMessageSenderUid: senderUid,
    };
    if (chat.exists) {
      transaction.update(chatRef, preview);
    } else {
      transaction.create(chatRef, {
        memberUids: [senderUid, recipientUid].sort(),
        createdAt: timestamp,
        ...preview,
      });
    }
  });

  try {
    await notifyChatMessage({ senderUid, recipientUid, messageId }, dependencies);
  } catch (error) {
    // The gift is paid for and visible in the chat without the push.
    console.error("Gift push failed:", error);
  }
}

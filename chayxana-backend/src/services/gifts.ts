import { createHash } from "node:crypto";
import { matchMaker } from "colyseus";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { DOMINO365_ROOM_TYPE } from "../rooms/Domino365RoomListing.js";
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
  /**
   * One of the two is not, or no longer, a real player at the table. Also said
   * after a block, which the blocked player shall not find out.
   */
  | "not_in_room"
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
  /** Set for a gift at the game table, where the two need not be friends. */
  roomId?: string;
}

/** The game room, as far as gifts are concerned. */
export interface GiftTable {
  seatsBoth(roomId: string, senderUid: string, recipientUid: string): Promise<boolean>;
  show(roomId: string, senderUid: string, recipientUid: string, giftId: string): Promise<void>;
}

export const gameTable: GiftTable = {
  async seatsBoth(roomId, senderUid, recipientUid) {
    const [room] = await matchMaker.query({ roomId });
    if (room?.name !== DOMINO365_ROOM_TYPE) return false;
    return matchMaker.remoteRoomCall(roomId, "seatsBoth", [senderUid, recipientUid]);
  },
  async show(roomId, senderUid, recipientUid, giftId) {
    await matchMaker.remoteRoomCall(roomId, "showGift", [senderUid, recipientUid, giftId]);
  },
};

function sumOfGifts(counts: Record<string, number> | undefined): { total: number; value: number } {
  let total = 0;
  let value = 0;
  for (const [giftId, count] of Object.entries(counts ?? {})) {
    total += count;
    value += count * (GIFTS.get(giftId)?.price ?? 0);
  }
  return { total, value };
}

/** Written by the app; see /blocks in its Firestore rules. */
async function isBlockedBetween(
  firestore: FirebaseFirestore.Firestore, first: string, second: string,
): Promise<boolean> {
  const blocks = firestore.collection("blocks");
  const found = await firestore.getAll(blocks.doc(`${first}_${second}`), blocks.doc(`${second}_${first}`));
  return found.some((block) => block.exists);
}

/**
 * Buys a gift: takes the diamonds and puts the gift onto the recipient's
 * profile, all or nothing. A friend also gets it into the chat; at a game table
 * everybody sees it instead. Clients cannot write such a message themselves, as
 * the Firestore rules reject the `giftId` field.
 */
export async function sendGift(
  input: GiftInput,
  dependencies: { firestore?: FirebaseFirestore.Firestore; messaging?: PushMessaging; table?: GiftTable } = {},
): Promise<void> {
  const { senderUid, recipientUid, giftId, price, messageId, roomId } = input;
  const gift = GIFTS.get(giftId);
  if (!gift) throw new GiftError("unknown_gift");

  const firestore = dependencies.firestore ?? getFirestore(getFirebaseApp());
  const pairKey = friendshipPairKey(senderUid, recipientUid);
  // Only to recognise a repeated request. The sender's history must not name
  // the friend, who may delete their account.
  const recipient = createHash("sha256").update(`${messageId}:${recipientUid}`).digest("hex").slice(0, 16);
  const friendshipRef = firestore.collection("friendships").doc(pairKey);
  const chatRef = firestore.collection("chats").doc(pairKey);
  const messageRef = chatRef.collection("messages").doc(messageId);
  const walletRef = firestore.collection("wallets").doc(senderUid);
  const receivedRef = firestore.collection("receivedGifts").doc(recipientUid);
  const debitRef = walletRef.collection("transactions").doc(`gift-${messageId}`);

  const table = dependencies.table ?? gameTable;
  const canReceive = roomId !== undefined &&
    await table.seatsBoth(roomId, senderUid, recipientUid) &&
    !await isBlockedBetween(firestore, senderUid, recipientUid);

  const isNew = await firestore.runTransaction(async (transaction): Promise<boolean> => {
    const [debit, message, friendship, wallet, chat, received] =
      await transaction.getAll(debitRef, messageRef, friendshipRef, walletRef, chatRef, receivedRef);
    if (debit.exists) {
      if (debit.get("giftId") === giftId && debit.get("recipient") === recipient) return false;
      throw new GiftError("message_conflict");
    }
    if (message.exists) throw new GiftError("message_conflict");
    if (price !== gift.price) throw new GiftError("price_changed");
    if (roomId !== undefined) {
      if (!canReceive) throw new GiftError("not_in_room");
    } else if (friendship.get("status") !== "accepted") {
      throw new GiftError("not_friends");
    }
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
      recipient,
      createdAt: timestamp,
    });
    // Shown on the recipient's profile, which every player may see. The sums
    // rank the players; the first gifts were counted without them.
    const past = sumOfGifts(received.get("counts"));
    transaction.set(
      receivedRef,
      {
        counts: { [giftId]: FieldValue.increment(1) },
        total: (received.get("total") ?? past.total) + 1,
        value: (received.get("value") ?? past.value) + gift.price,
        updatedAt: timestamp,
      },
      { merge: true },
    );
    if (roomId !== undefined) return true;

    transaction.create(messageRef, { senderUid, text, giftId, createdAt: timestamp });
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
    return true;
  });

  if (roomId !== undefined) {
    // A repeated request was already shown.
    if (!isNew) return;
    try {
      await table.show(roomId, senderUid, recipientUid, giftId);
    } catch (error) {
      // The game may have just ended; the gift is on the profile anyway.
      console.error("Showing a gift failed:", error);
    }
    return;
  }

  try {
    await notifyChatMessage({ senderUid, recipientUid, messageId }, dependencies);
  } catch (error) {
    // The gift is paid for and visible in the chat without the push.
    console.error("Gift push failed:", error);
  }
}

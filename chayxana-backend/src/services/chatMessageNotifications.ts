import { getFirestore, type Timestamp } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { getFirebaseApp } from "./firebase.js";
import { friendshipPairKey } from "./friendRequestNotifications.js";
import { loadDisplayName, loadUserTokenTargets, sendPush, type PushMessaging } from "./pushDelivery.js";

const MAX_PREVIEW_LENGTH = 150;

export class ChatMessageNotFoundError extends Error {
  constructor() {
    super("No such chat message from this user to a friend");
    this.name = "ChatMessageNotFoundError";
  }
}

function preview(text: string): string {
  const characters = [...text];
  return characters.length > MAX_PREVIEW_LENGTH
    ? `${characters.slice(0, MAX_PREVIEW_LENGTH).join("")}…`
    : text;
}

/**
 * Pushes a saved chat message to the recipient's devices. There is no setting
 * to turn this off. The text and sender come from Firestore, never the caller.
 *
 * Each sender's messages are pushed in order and at most once: a message no
 * newer than the last pushed one is skipped. Its notification would have been
 * replaced by the newer one anyway, because a chat shares one Android tag.
 */
export async function notifyChatMessage(
  input: { senderUid: string; recipientUid: string; messageId: string },
  dependencies: { firestore?: FirebaseFirestore.Firestore; messaging?: PushMessaging } = {},
): Promise<void> {
  const { senderUid, recipientUid, messageId } = input;
  const firestore = dependencies.firestore ?? getFirestore(getFirebaseApp());
  const messaging = dependencies.messaging ?? getMessaging(getFirebaseApp());
  const pairKey = friendshipPairKey(senderUid, recipientUid);
  const messageRef = firestore.collection("chats").doc(pairKey).collection("messages").doc(messageId);
  const friendshipRef = firestore.collection("friendships").doc(pairKey);
  const markerRef = firestore.collection("chatMessageNotifications").doc(pairKey)
    .collection("senders").doc(senderUid);

  const text = await firestore.runTransaction(async (transaction): Promise<string | null> => {
    const [message, friendship, marker] = await transaction.getAll(messageRef, friendshipRef, markerRef);
    const messageText: unknown = message.get("text");
    const createdAt: Timestamp | undefined = message.get("createdAt");
    if (
      message.get("senderUid") !== senderUid || typeof messageText !== "string" || !createdAt ||
      friendship.get("status") !== "accepted"
    ) {
      throw new ChatMessageNotFoundError();
    }
    const lastPushed: Timestamp | undefined = marker.get("messageCreatedAt");
    if (lastPushed && createdAt.valueOf() <= lastPushed.valueOf()) return null;
    transaction.set(markerRef, { messageCreatedAt: createdAt });
    // Only the gift service can write this field.
    return message.get("giftId") ? `Sizə hədiyyə göndərdi: ${messageText}` : messageText;
  });
  if (text === null) return;

  const [targets, name] = await Promise.all([
    loadUserTokenTargets(firestore, recipientUid),
    loadDisplayName(firestore, senderUid),
  ]);
  await sendPush(firestore, messaging, targets, {
    notification: { title: name, body: preview(text) },
    data: { type: "chat_message", senderUid, pairKey },
    android: { priority: "high", notification: { tag: `chat_${pairKey}` } },
  });
}

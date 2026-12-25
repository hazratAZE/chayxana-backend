import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { getFirebaseApp } from "./firebase.js";
import { selectTokenTargets, sendPush, type PushMessaging } from "./pushDelivery.js";

/** Stops a withdraw-and-resend loop from flooding the recipient with pushes. */
const RESEND_COOLDOWN_MS = 60 * 60 * 1000;
const MAX_NAME_LENGTH = 50;

export class FriendRequestNotFoundError extends Error {
  constructor() {
    super("No pending friend request from this user");
    this.name = "FriendRequestNotFoundError";
  }
}

/** Must match FriendshipRepository.pairKeyFor in the app and firestore.rules. */
export function friendshipPairKey(firstUid: string, secondUid: string): string {
  const [first, second] = [firstUid, secondUid].sort();
  return `${first.length}:${first}:${second.length}:${second}`;
}

/**
 * Pushes a pending friend request to the recipient's devices, at most once per
 * request. The request and the sender's name are read from Firestore, never
 * taken from the caller.
 */
export async function notifyFriendRequest(
  input: { requesterUid: string; recipientUid: string },
  dependencies: { firestore?: FirebaseFirestore.Firestore; messaging?: PushMessaging } = {},
): Promise<void> {
  const { requesterUid, recipientUid } = input;
  const firestore = dependencies.firestore ?? getFirestore(getFirebaseApp());
  const messaging = dependencies.messaging ?? getMessaging(getFirebaseApp());
  const pairKey = friendshipPairKey(requesterUid, recipientUid);
  const friendshipRef = firestore.collection("friendships").doc(pairKey);
  const markerRef = firestore.collection("friendRequestNotifications").doc(pairKey);

  const claimed = await firestore.runTransaction(async (transaction) => {
    const [friendship, marker] = await transaction.getAll(friendshipRef, markerRef);
    if (
      friendship.get("status") !== "pending" ||
      friendship.get("requesterUid") !== requesterUid ||
      friendship.get("recipientUid") !== recipientUid
    ) {
      throw new FriendRequestNotFoundError();
    }
    const requestId = friendship.get("requestId");
    if (marker.get("requestId") === requestId) return false;
    const lastSentAt: number = marker.get("sentAt")?.toMillis?.() ?? 0;
    if (marker.get("requesterUid") === requesterUid && Date.now() - lastSentAt < RESEND_COOLDOWN_MS) {
      return false;
    }
    transaction.set(markerRef, { requestId, requesterUid, sentAt: FieldValue.serverTimestamp() });
    return true;
  });
  if (!claimed) return;

  try {
    const [devices, profile] = await Promise.all([
      firestore.collection("userPushTokens").doc(recipientUid).collection("fcmDevices").get(),
      firestore.collection("userDirectory").doc(requesterUid).get(),
    ]);
    const targets = selectTokenTargets(devices.docs, "friendInvites");
    const rawName = profile.get("displayName");
    const name = typeof rawName === "string"
      ? [...rawName.trim()].slice(0, MAX_NAME_LENGTH).join("")
      : "";
    await sendPush(firestore, messaging, targets, {
      notification: {
        title: "Yeni dostluq sorğusu",
        body: `${name || "Oyunçu"} sizə dostluq sorğusu göndərdi.`,
      },
      data: { type: "friend_request", requesterUid },
    });
  } catch (error) {
    // Nothing was delivered as far as we know, so let the caller try again.
    await markerRef.delete().catch((): void => {});
    throw error;
  }
}

import { matchMaker } from "colyseus";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import {
  DOMINO365_ROOM_TYPE,
  DOMINO_GAME_TITLES,
  isDominoRoomType,
  type DominoRoomType,
  type InviteSeatResult,
} from "../rooms/Domino365RoomListing.js";
import { getFirebaseApp } from "./firebase.js";
import { friendshipPairKey } from "./friendRequestNotifications.js";
import { loadDisplayName, loadUserTokenTargets, sendPush, type PushMessaging } from "./pushDelivery.js";

/** The seat is held this long, so inviting again sooner has no use. */
const SAME_ROOM_COOLDOWN_MS = 30_000;
/** Stops new rooms from being used to flood one friend with pushes. */
const ANY_ROOM_COOLDOWN_MS = 15_000;
/** A push that arrives later than this would invite to a game already started. */
const PUSH_TTL_MS = 2 * 60_000;

export type GameInviteFailure =
  | "not_friends"
  | "already_invited"
  | Extract<InviteSeatResult, { ok: false }>["reason"];

export class GameInviteError extends Error {
  constructor(readonly reason: GameInviteFailure) {
    super(reason);
    this.name = "GameInviteError";
  }
}

export interface GameInviteInput {
  senderUid: string;
  recipientUid: string;
  roomId: string;
}

async function holdSeat({ roomId, senderUid, recipientUid }: GameInviteInput): Promise<InviteSeatResult> {
  const [room] = await matchMaker.query({ roomId });
  if (!isDominoRoomType(room?.name)) return { ok: false, reason: "room_closed" };
  return matchMaker.remoteRoomCall(roomId, "holdSeatForInvite", [senderUid, recipientUid]);
}

/**
 * Invites a friend to the waiting room the sender is sitting in: holds a seat,
 * saves the invite for the friend's app, and pushes it to their devices. The
 * friendship, the room, its stake and the sender's name are all read here.
 */
export async function sendGameInvite(
  input: GameInviteInput,
  dependencies: {
    firestore?: FirebaseFirestore.Firestore;
    messaging?: PushMessaging;
    holdSeat?: (input: GameInviteInput) => Promise<InviteSeatResult>;
  } = {},
): Promise<void> {
  const { senderUid, recipientUid, roomId } = input;
  const firestore = dependencies.firestore ?? getFirestore(getFirebaseApp());
  const messaging = dependencies.messaging ?? getMessaging(getFirebaseApp());
  const friendshipRef = firestore.collection("friendships").doc(friendshipPairKey(senderUid, recipientUid));
  // Kept apart from the invite, which the recipient may delete at any time.
  const markerRef = firestore.collection("gameInviteNotifications").doc(recipientUid)
    .collection("senders").doc(senderUid);

  await firestore.runTransaction(async (transaction) => {
    const [friendship, marker] = await transaction.getAll(friendshipRef, markerRef);
    if (friendship.get("status") !== "accepted") throw new GameInviteError("not_friends");
    const age = Date.now() - (marker.get("sentAt")?.toMillis?.() ?? 0);
    const cooldown = marker.get("roomId") === roomId ? SAME_ROOM_COOLDOWN_MS : ANY_ROOM_COOLDOWN_MS;
    if (age < cooldown) throw new GameInviteError("already_invited");
    transaction.set(markerRef, { roomId, sentAt: FieldValue.serverTimestamp() });
  });

  let stake: number;
  let game: DominoRoomType;
  let seats: number;
  let senderName: string;
  try {
    const seat = await (dependencies.holdSeat ?? holdSeat)(input);
    if (seat.ok === false) throw new GameInviteError(seat.reason);
    stake = seat.stake;
    game = seat.game ?? DOMINO365_ROOM_TYPE;
    seats = seat.seats ?? 4;
    senderName = await loadDisplayName(firestore, senderUid);
    // One invite per sender: a newer room replaces the older one.
    await firestore.collection("gameInvites").doc(recipientUid).collection("received").doc(senderUid)
      .set({ senderUid, senderName, roomId, stake, game, seats, createdAt: FieldValue.serverTimestamp() });
  } catch (error) {
    // The friend was not told anything, so let the sender try again.
    await markerRef.delete().catch((): void => {});
    throw error;
  }

  try {
    const targets = await loadUserTokenTargets(firestore, recipientUid, "friendInvites");
    const entry = stake > 0 ? ` Giriş: ${stake} Coin.` : "";
    await sendPush(firestore, messaging, targets, {
      notification: {
        title: "Oyuna dəvət",
        body: `${senderName} sizi ${DOMINO_GAME_TITLES[game]} oyununa dəvət edir.${entry}`,
      },
      data: { type: "game_invite", senderUid, roomId },
      android: {
        priority: "high",
        ttl: PUSH_TTL_MS,
        notification: { tag: `game_invite_${senderUid}` },
      },
    });
  } catch (error) {
    // The invite is saved and visible in the friend's app without the push.
    console.error("Game invite push failed:", error);
  }
}

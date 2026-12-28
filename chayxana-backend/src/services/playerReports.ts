import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getFirebaseApp } from "./firebase.js";
import { friendshipPairKey } from "./friendRequestNotifications.js";
import { gameTable, type GiftTable } from "./gifts.js";
import { loadDisplayName } from "./pushDelivery.js";

/** Keep in sync with ReportReason in the app. */
export const REPORT_REASONS = ["cheating", "insult", "spam", "stalling", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export class NotAtTableError extends Error {
  constructor() {
    super("The two players share neither this table nor a chat");
    this.name = "NotAtTableError";
  }
}

export interface PlayerReportInput {
  reporterUid: string;
  reportedUid: string;
  /** The table both sit at; without it the report is about their chat. */
  roomId?: string;
  reason: ReportReason;
}

/**
 * Saves a complaint about a player at the same table or in a chat for the
 * game's owner, who finds it in the Firebase console under `playerReports`.
 * Clients cannot read them. One player counts once per game, and once a day for
 * a chat, however often they complain. The messages themselves stay in the
 * chat, where players cannot change them: `chats/{chatId}/messages`.
 */
export async function reportPlayer(
  input: PlayerReportInput,
  dependencies: { firestore?: FirebaseFirestore.Firestore; table?: Pick<GiftTable, "seatsBoth"> } = {},
): Promise<void> {
  const { reporterUid, reportedUid, roomId, reason } = input;
  const firestore = dependencies.firestore ?? getFirestore(getFirebaseApp());
  const chatId = friendshipPairKey(reporterUid, reportedUid);
  const areRelated = roomId === undefined
    ? (await firestore.collection("chats").doc(chatId).get()).exists
    : await (dependencies.table ?? gameTable).seatsBoth(roomId, reporterUid, reportedUid);
  if (!areRelated) throw new NotAtTableError();

  const [reporterName, reportedName] = await Promise.all(
    [reporterUid, reportedUid].map((uid) => loadDisplayName(firestore, uid)),
  );
  const occasion = roomId ?? `chat-${new Date().toISOString().slice(0, 10)}`;
  await firestore.collection("playerReports").doc(`${occasion}_${reporterUid}_${reportedUid}`).set({
    reporterUid, reporterName, reportedUid, reportedName, reason,
    ...(roomId === undefined ? { chatId } : { roomId }),
    createdAt: FieldValue.serverTimestamp(),
  });
}

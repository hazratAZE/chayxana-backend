import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getFirebaseApp } from "./firebase.js";
import { gameTable, type GiftTable } from "./gifts.js";
import { loadDisplayName } from "./pushDelivery.js";

/** Keep in sync with ReportReason in the app. */
export const REPORT_REASONS = ["cheating", "insult", "stalling", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export class NotAtTableError extends Error {
  constructor() {
    super("The two players do not sit at this table");
    this.name = "NotAtTableError";
  }
}

export interface PlayerReportInput {
  reporterUid: string;
  reportedUid: string;
  roomId: string;
  reason: ReportReason;
}

/**
 * Saves a complaint about a player at the same table for the game's owner, who
 * finds it in the Firebase console under `playerReports`. Clients cannot read
 * them. One player counts once per game, however often they complain.
 */
export async function reportPlayer(
  input: PlayerReportInput,
  dependencies: { firestore?: FirebaseFirestore.Firestore; table?: Pick<GiftTable, "seatsBoth"> } = {},
): Promise<void> {
  const { reporterUid, reportedUid, roomId, reason } = input;
  const firestore = dependencies.firestore ?? getFirestore(getFirebaseApp());
  const table = dependencies.table ?? gameTable;
  if (!await table.seatsBoth(roomId, reporterUid, reportedUid)) throw new NotAtTableError();

  const [reporterName, reportedName] = await Promise.all(
    [reporterUid, reportedUid].map((uid) => loadDisplayName(firestore, uid)),
  );
  await firestore.collection("playerReports").doc(`${roomId}_${reporterUid}_${reportedUid}`).set({
    reporterUid, reporterName, reportedUid, reportedName, roomId, reason,
    createdAt: FieldValue.serverTimestamp(),
  });
}

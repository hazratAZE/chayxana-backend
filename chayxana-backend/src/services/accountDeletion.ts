import type { Auth } from "firebase-admin/auth";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getFirebaseAuth } from "./firebase.js";
import { PURCHASES } from "./purchases.js";
import { OPEN_STAKES } from "./roomStakes.js";
import { WEEKLY_PLAYERS, WEEKLY_STATS, WEEKLY_STATS_101 } from "./gameWeek.js";

/**
 * Documents that belong to one player alone, with everything below them. A new
 * collection with personal data must be added here.
 */
const OWN_COLLECTIONS = [
  "users",
  "userDirectory",
  "wallets",
  "domino365Stats",
  "domino101Stats",
  "userPushTokens",
  "receivedGifts",
  "gameInvites",
  "gameInviteNotifications",
] as const;

async function deleteOwnDocuments(uid: string, firestore: Firestore): Promise<void> {
  // The weeks have no documents of their own, which only this call lists.
  const weeks = (await Promise.all([WEEKLY_STATS, WEEKLY_STATS_101].map((name) =>
    firestore.collection(name).listDocuments()))).flat();
  await Promise.all([
    ...OWN_COLLECTIONS.map((name) =>
      firestore.recursiveDelete(firestore.collection(name).doc(uid))),
    ...weeks.map((week) => week.collection(WEEKLY_PLAYERS).doc(uid).delete()),
  ]);
}

/** Friendships and chats, which another player shares. */
async function deleteSharedDocuments(uid: string, firestore: Firestore): Promise<void> {
  const [friendships, chats] = await Promise.all(
    ["friendships", "chats"].map((name) =>
      firestore.collection(name).where("memberUids", "array-contains", uid).get()),
  );

  const otherUidByPair = new Map<string, string>();
  for (const pair of [...friendships.docs, ...chats.docs]) {
    const other = (pair.get("memberUids") as string[]).find((member) => member !== uid);
    if (other) otherUidByPair.set(pair.id, other);
  }
  for (const [pairKey, otherUid] of otherUidByPair) {
    await Promise.all([
      firestore.recursiveDelete(firestore.collection("chats").doc(pairKey)),
      firestore.recursiveDelete(firestore.collection("chatMessageNotifications").doc(pairKey)),
      firestore.collection("friendRequestNotifications").doc(pairKey).delete(),
      firestore.collection("gameInvites").doc(otherUid).collection("received").doc(uid).delete(),
      firestore.collection("gameInviteNotifications").doc(otherUid)
        .collection("senders").doc(uid).delete(),
    ]);
    // Last, because a retry finds the other documents through it.
    await firestore.collection("friendships").doc(pairKey).delete();
  }
}

/** Records the server keeps by ID: ad attempts, complaints, blocks, and results of other players too. */
async function deleteServerRecords(uid: string, firestore: Firestore): Promise<void> {
  const [claims, stakes, reportsBy, reportsAbout, blocksBy, blocksOf, purchases, results365, results101] = await Promise.all([
    firestore.collection("rewardedAdClaims").where("uid", "==", uid).get(),
    firestore.collection(OPEN_STAKES).where("uid", "==", uid).get(),
    firestore.collection("playerReports").where("reporterUid", "==", uid).get(),
    firestore.collection("playerReports").where("reportedUid", "==", uid).get(),
    firestore.collection("blocks").where("blockerUid", "==", uid).get(),
    firestore.collection("blocks").where("blockedUid", "==", uid).get(),
    firestore.collection(PURCHASES).where("uid", "==", uid).get(),
    ...["domino365GameResults", "domino101GameResults"].map((name) =>
      firestore.collection(name).where("participantUids", "array-contains", uid).get()),
  ]);
  const writer = firestore.bulkWriter();
  const writes = [
    ...[claims, stakes, reportsBy, reportsAbout, blocksBy, blocksOf].flatMap((records) =>
      records.docs.map((record) => writer.delete(record.ref))),
    ...[...results365.docs, ...results101.docs].map((result) =>
      writer.update(result.ref, { participantUids: FieldValue.arrayRemove(uid) })),
    // Stays without an owner, so that the same order can never be credited again.
    ...purchases.docs.map((purchase) =>
      writer.update(purchase.ref, { uid: FieldValue.delete() })),
  ];
  await Promise.all([...writes, writer.close()]);
}

/**
 * Deletes a player for good. Safe to repeat: when a step fails, the sign-in
 * account still exists and the player can simply try again.
 */
export async function deleteAccount(
  uid: string,
  firestore: Firestore = getFirestore(),
  auth: Pick<Auth, "deleteUser"> = getFirebaseAuth(),
): Promise<void> {
  // A path like "a/b" would point to a different document.
  if (!uid || uid.includes("/")) throw new Error("A verified UID is required");

  await deleteSharedDocuments(uid, firestore);
  await deleteServerRecords(uid, firestore);
  await deleteOwnDocuments(uid, firestore);
  try {
    await auth.deleteUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code !== "auth/user-not-found") throw error;
  }
  // Another phone of the player may have saved something in the meantime.
  await deleteOwnDocuments(uid, firestore);
}

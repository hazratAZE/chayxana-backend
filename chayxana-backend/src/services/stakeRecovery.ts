import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getFirebaseApp } from "./firebase.js";
import { GAME_SERVER_ID, OPEN_STAKES, refundRoomStake, type RoomStake, type StakeDatabaseLike } from "./roomStakes.js";

const GAME_SERVERS = "gameServers";
const HEARTBEAT_INTERVAL_MS = 60_000;
const CHECK_INTERVAL_MS = 2 * 60_000;
/** Several heartbeats, as one may be lost while the server is well. */
const DEAD_AFTER_MS = 5 * 60_000;
const FORGET_SERVER_AFTER_MS = 24 * 60 * 60_000;

/** Says that the games of this server are still being played. */
export async function sendHeartbeat(firestore: Firestore, serverId: string = GAME_SERVER_ID): Promise<void> {
  await firestore.collection(GAME_SERVERS).doc(serverId).set({ lastSeenAt: FieldValue.serverTimestamp() });
}

/**
 * Gives back the stakes of games whose server died in the middle: killed, out
 * of memory or cut off. An orderly restart refunds by itself. While a new
 * version is rolled out two servers run side by side, so a stake is only
 * touched once its own server has been silent for a while. The refund uses the
 * record every settlement uses, so nobody is ever paid twice.
 */
export async function recoverLostStakes(
  firestore: Firestore,
  now: number = Date.now(),
  ownServerId: string = GAME_SERVER_ID,
): Promise<number> {
  const isOld = (time: unknown) =>
    now - ((time as { toMillis?(): number } | undefined)?.toMillis?.() ?? 0) > DEAD_AFTER_MS;
  // The age also covers a server that has not sent its first heartbeat yet.
  const stakes = (await firestore.collection(OPEN_STAKES).get()).docs
    .filter((stake) => stake.get("serverId") !== ownServerId && isOld(stake.get("createdAt")));
  if (stakes.length === 0) return 0;

  const serverIds = [...new Set(stakes.map((stake) => String(stake.get("serverId"))))];
  const servers = await firestore.getAll(
    ...serverIds.map((id) => firestore.collection(GAME_SERVERS).doc(id)),
  );
  const dead = new Set(servers.filter((server) => isOld(server.get("lastSeenAt"))).map((server) => server.id));

  let refunded = 0;
  for (const stake of stakes) {
    if (!dead.has(String(stake.get("serverId")))) continue;
    const { uid, roomId, sessionId, amount, game } = stake.data() as RoomStake;
    try {
      const isRefunded = await refundRoomStake(
        { uid, roomId, sessionId, amount, game }, firestore as unknown as StakeDatabaseLike,
      );
      if (isRefunded) refunded++;
    } catch (error) {
      // The others must still get theirs; this one is tried again.
      console.error(`[stake recovery] refund failed for ${stake.id}:`, error);
    }
  }
  return refunded;
}

async function forgetOldServers(firestore: Firestore): Promise<void> {
  const old = await firestore.collection(GAME_SERVERS)
    .where("lastSeenAt", "<", new Date(Date.now() - FORGET_SERVER_AFTER_MS)).limit(100).get();
  await Promise.all(old.docs.map((server) => server.ref.delete()));
}

/** Runs next to the games, so that a crash is made good by whoever comes next. */
export function startStakeRecovery(): void {
  const guarded = (name: string, task: (firestore: Firestore) => Promise<void>) => {
    let isRunning = false;
    return async () => {
      if (isRunning) return;
      isRunning = true;
      try {
        await task(getFirestore(getFirebaseApp()));
      } catch (error) {
        console.error(`[stake recovery] ${name} will be tried again:`, error);
      } finally {
        isRunning = false;
      }
    };
  };
  const beat = guarded("heartbeat", (firestore) => sendHeartbeat(firestore));
  const check = guarded("check", async (firestore) => {
    const refunded = await recoverLostStakes(firestore);
    if (refunded > 0) console.log(`[stake recovery] ${refunded} stakes given back after a crash`);
  });
  void beat();
  void check();
  void guarded("cleanup", forgetOldServers)();
  setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS).unref();
  setInterval(() => void check(), CHECK_INTERVAL_MS).unref();
}

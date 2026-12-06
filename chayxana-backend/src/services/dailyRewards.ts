import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";

export const DAILY_REWARD_AMOUNTS = [10, 15, 20, 25, 30, 40] as const;
export const DAILY_REWARD_COOLDOWN_MS = 4 * 60 * 60 * 1000;
export interface DailyRewardStatus {
  canClaim: boolean;
  nextRewardStep: number;
  rewardCoins: number;
  nextAvailableAt: string | null;
  remainingSeconds: number;
}
export interface DailyRewardClaimResult extends DailyRewardStatus {
  claimed: boolean;
  claimedStep: number | null;
  coinsAwarded: number;
}
export interface DailyRewardSnapshotLike {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}
export interface DailyRewardReferenceLike {
  collection(name: string): { doc(id?: string): DailyRewardReferenceLike };
}
export interface DailyRewardTransactionLike {
  get(reference: DailyRewardReferenceLike): Promise<DailyRewardSnapshotLike>;
  update(reference: DailyRewardReferenceLike, data: Record<string, unknown>): void;
  create(reference: DailyRewardReferenceLike, data: Record<string, unknown>): void;
}
export interface DailyRewardDatabaseLike {
  collection(name: string): { doc(id: string): DailyRewardReferenceLike };
  runTransaction<T>(
    updateFunction: (transaction: DailyRewardTransactionLike) => Promise<T>,
  ): Promise<T>;
}
export class DailyRewardCooldownError extends Error {
  constructor(readonly status: DailyRewardStatus) {
    super("Daily reward cooldown is active");
    this.name = "DailyRewardCooldownError";
  }
}
export class DailyRewardWalletMissingError extends Error {
  constructor() {
    super("Wallet does not exist");
    this.name = "DailyRewardWalletMissingError";
  }
}
function asMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "object" && value !== null && "toMillis" in value &&
      typeof value.toMillis === "function") {
    const millis = value.toMillis();
    return typeof millis === "number" ? millis : null;
  }
  return null;
}
function stepIndex(wallet: Record<string, unknown>): number {
  const value = wallet.dailyRewardIndex;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 6
    ? value : 0;
}
function statusFor(index: number, lastClaim: number | null, now: number): DailyRewardStatus {
  const nextMillis = lastClaim === null ? null : lastClaim + DAILY_REWARD_COOLDOWN_MS;
  const remaining = nextMillis === null ? 0 : Math.max(0, Math.ceil((nextMillis - now) / 1000));
  return {
    canClaim: remaining === 0,
    nextRewardStep: index + 1,
    rewardCoins: DAILY_REWARD_AMOUNTS[index],
    nextAvailableAt: nextMillis === null ? null : new Date(nextMillis).toISOString(),
    remainingSeconds: remaining,
  };
}
/** Missing reward fields mean the first reward is ready. */
export async function getDailyRewardStatus(
  uid: string,
  database: DailyRewardDatabaseLike = getFirestore() as unknown as DailyRewardDatabaseLike,
  now: () => number = () => Date.now(),
): Promise<DailyRewardStatus> {
  if (!uid || uid.trim().length === 0) throw new Error("Verified UID required");
  const walletRef = database.collection("wallets").doc(uid);
  return database.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(walletRef);
    const wallet = snapshot.data() ?? {};
    return statusFor(stepIndex(wallet), asMillis(wallet.dailyRewardLastClaimAt), now());
  });
}
/** Credits one reward and writes its cooldown state/history atomically. */
export async function claimDailyReward(
  uid: string,
  database: DailyRewardDatabaseLike = getFirestore() as unknown as DailyRewardDatabaseLike,
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
  now: () => number = () => Date.now(),
): Promise<DailyRewardClaimResult> {
  if (!uid || uid.trim().length === 0) throw new Error("Verified UID required");
  const walletRef = database.collection("wallets").doc(uid);
  const historyRef = walletRef.collection("transactions").doc();
  return database.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(walletRef);
    if (!snapshot.exists) throw new DailyRewardWalletMissingError();
    const wallet = snapshot.data() ?? {};
    const index = stepIndex(wallet);
    const nowMillis = now();
    const current = statusFor(index, asMillis(wallet.dailyRewardLastClaimAt), nowMillis);
    if (!current.canClaim) throw new DailyRewardCooldownError(current);
    const coins = wallet.coins;
    if (typeof coins !== "number" || !Number.isSafeInteger(coins) || coins < 0) {
      throw new Error("Invalid wallet balance");
    }
    const amount = DAILY_REWARD_AMOUNTS[index];
    const nextIndex = (index + 1) % DAILY_REWARD_AMOUNTS.length;
    transaction.update(walletRef, {
      coins: coins + amount,
      updatedAt: serverTimestamp(),
      dailyRewardIndex: nextIndex,
      dailyRewardLastClaimAt: Timestamp.fromMillis(nowMillis),
    });
    transaction.create(historyRef, {
      type: "credit",
      currency: "coins",
      amount,
      reason: "daily_reward",
      createdAt: serverTimestamp(),
    });
    return {
      claimed: true,
      claimedStep: index + 1,
      coinsAwarded: amount,
      canClaim: false,
      nextRewardStep: nextIndex + 1,
      rewardCoins: DAILY_REWARD_AMOUNTS[nextIndex],
      nextAvailableAt: new Date(nowMillis + DAILY_REWARD_COOLDOWN_MS).toISOString(),
      remainingSeconds: DAILY_REWARD_COOLDOWN_MS / 1000,
    };
  });
}

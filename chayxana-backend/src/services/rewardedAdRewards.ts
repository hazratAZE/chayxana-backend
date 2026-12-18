import { createVerify, randomUUID } from "node:crypto";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const ADMOB_KEYS_URL = "https://www.gstatic.com/admob/reward/verifier-keys.json";
const CLAIM_TTL_MS = 15 * 60 * 1000;
const REWARD_COINS = 50;
export const AD_REWARD_COOLDOWN_MS = 8 * 60 * 60 * 1000;

export interface RewardedAdAvailability {
  canClaim: boolean;
  nextAvailableAt: number | null;
  remainingSeconds: number;
}

export class AdRewardCooldownError extends Error {
  constructor(readonly availability: RewardedAdAvailability) {
    super("Ad reward cooldown active");
    this.name = "AdRewardCooldownError";
  }
}

function timestampMillis(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object" && value !== null) {
    const candidate = value as { toMillis?: () => number; seconds?: number };
    if (typeof candidate.toMillis === "function") return candidate.toMillis();
    if (typeof candidate.seconds === "number") return candidate.seconds * 1000;
  }
  return null;
}

function availabilityFor(lastClaimValue: unknown, nowMillis: number): RewardedAdAvailability {
  const lastClaimAt = timestampMillis(lastClaimValue);
  if (lastClaimAt === null) {
    return { canClaim: true, nextAvailableAt: null, remainingSeconds: 0 };
  }
  const nextAvailableAt = lastClaimAt + AD_REWARD_COOLDOWN_MS;
  const remainingSeconds = Math.max(0, Math.ceil((nextAvailableAt - nowMillis) / 1000));
  return {
    canClaim: remainingSeconds === 0,
    nextAvailableAt: remainingSeconds === 0 ? null : nextAvailableAt,
    remainingSeconds,
  };
}

function requireCooldownComplete(lastClaimValue: unknown, nowMillis: number): void {
  const availability = availabilityFor(lastClaimValue, nowMillis);
  if (!availability.canClaim) throw new AdRewardCooldownError(availability);
}

/** Direct reward grants are reserved for a non-production development server. */
export async function awardDebugAdReward(
  uid: string,
  requestId: string,
  database: DatabaseLike = getFirestore() as unknown as DatabaseLike,
  now: () => number = () => Date.now(),
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
): Promise<boolean> {
  if (!uid.trim() || !/^[A-Fa-f0-9]{32}$/.test(requestId)) {
    throw new Error("Invalid debug reward identity");
  }
  const walletRef = database.collection("wallets").doc(uid);
  const transactionRef = walletRef.collection("transactions").doc(`debug-ad-${requestId}`);
  return database.runTransaction(async (transaction) => {
    const [walletSnapshot, rewardSnapshot] = await Promise.all([
      transaction.get(walletRef),
      transaction.get(transactionRef),
    ]);
    if (rewardSnapshot.exists) return false;
    const wallet = walletSnapshot.data();
    if (!walletSnapshot.exists || typeof wallet?.coins !== "number" ||
        !Number.isSafeInteger(wallet.coins) || wallet.coins < 0 ||
        typeof wallet.diamonds !== "number") {
      throw new Error("Wallet is not available for ad reward");
    }
    requireCooldownComplete(wallet.adRewardLastClaimAt, now());
    transaction.update(walletRef, {
      coins: wallet.coins + REWARD_COINS,
      adRewardLastClaimAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    transaction.create(transactionRef, {
      type: "credit",
      currency: "coins",
      amount: REWARD_COINS,
      reason: "debug_rewarded_ad",
      createdAt: serverTimestamp(),
    });
    return true;
  });
}

interface SnapshotLike {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

interface DocumentReferenceLike {
  get(): Promise<SnapshotLike>;
  set(data: Record<string, unknown>): Promise<unknown>;
  collection(name: string): { doc(id: string): DocumentReferenceLike };
}

interface TransactionLike {
  get(reference: DocumentReferenceLike): Promise<SnapshotLike>;
  create(reference: DocumentReferenceLike, data: Record<string, unknown>): void;
  update(reference: DocumentReferenceLike, data: Record<string, unknown>): void;
  set(reference: DocumentReferenceLike, data: Record<string, unknown>, options?: { merge: boolean }): void;
}

interface DatabaseLike {
  collection(name: string): { doc(id: string): DocumentReferenceLike };
  runTransaction<T>(update: (transaction: TransactionLike) => Promise<T>): Promise<T>;
}

interface AdMobKeyResponse {
  keys?: Array<{ keyId?: number; pem?: string }>;
}

let cachedKeys: Map<number, string> | null = null;
let cachedKeysAt = 0;
let pendingKeys: Promise<Map<number, string>> | null = null;

async function loadAdMobKeys(fetcher: typeof fetch = fetch): Promise<Map<number, string>> {
  if (cachedKeys && Date.now() - cachedKeysAt < 23 * 60 * 60 * 1000) return cachedKeys;
  if (pendingKeys) return pendingKeys;
  pendingKeys = (async () => {
    const response = await fetcher(ADMOB_KEYS_URL, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("AdMob verification keys unavailable");
    const payload = await response.json() as AdMobKeyResponse;
    const keys = new Map<number, string>();
    for (const item of payload.keys ?? []) {
      if (Number.isSafeInteger(item.keyId) && typeof item.pem === "string") {
        keys.set(item.keyId!, item.pem);
      }
    }
    if (keys.size === 0) throw new Error("AdMob verification keys are invalid");
    cachedKeys = keys;
    cachedKeysAt = Date.now();
    return keys;
  })();
  try {
    return await pendingKeys;
  } finally {
    pendingKeys = null;
  }
}

export interface RewardedAdCallback {
  uid: string;
  claimId: string;
  transactionId: string;
  rewardAmount: number;
  rewardItem: string;
  adUnit: string;
}

/** Verifies the original signed query before trusting any callback fields. */
export async function verifyAdMobRewardCallback(
  rawQuery: string,
  dependencies: {
    fetcher?: typeof fetch;
    keys?: Map<number, string>;
    allowedAdUnits?: string[];
  } = {},
): Promise<RewardedAdCallback> {
  const values = new URLSearchParams(rawQuery);
  const signatureText = values.get("signature");
  const keyIdText = values.get("key_id");
  const signatureIndex = rawQuery.lastIndexOf("&signature=");
  if (!signatureText || !keyIdText || signatureIndex < 0) {
    throw new Error("Incomplete AdMob callback");
  }
  const keyId = Number(keyIdText);
  const keys = dependencies.keys ?? await loadAdMobKeys(dependencies.fetcher);
  const pem = keys.get(keyId);
  if (!pem) throw new Error("Unknown AdMob signing key");
  const signature = Buffer.from(signatureText.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const signedQuery = rawQuery.slice(0, signatureIndex);
  const verifier = createVerify("SHA256");
  verifier.update(signedQuery, "utf8");
  verifier.end();
  if (!verifier.verify(pem, signature)) throw new Error("Invalid AdMob callback signature");

  const uid = values.get("user_id") ?? "";
  const claimId = values.get("custom_data") ?? "";
  const transactionId = values.get("transaction_id") ?? "";
  const rewardAmount = Number(values.get("reward_amount"));
  const rewardItem = values.get("reward_item") ?? "";
  const adUnit = values.get("ad_unit") ?? "";
  const allowlist = dependencies.allowedAdUnits ?? (process.env.ADMOB_REWARDED_AD_UNIT_IDS ?? "")
    .split(",").map((value) => value.trim()).filter(Boolean);

  if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(claimId) || !/^[A-Fa-f0-9]{16,128}$/.test(transactionId)) {
    throw new Error("Invalid AdMob callback identity");
  }
  if (rewardAmount !== REWARD_COINS || rewardItem.toLowerCase() !== "coins") {
    throw new Error("Unexpected AdMob reward configuration");
  }
  if (allowlist.length === 0 || !allowlist.includes(adUnit)) {
    throw new Error("AdMob ad unit is not configured for rewards");
  }
  return { uid, claimId, transactionId, rewardAmount, rewardItem, adUnit };
}

/** Creates a short-lived, authenticated ad attempt for the client SSV custom_data. */
export async function createRewardedAdClaim(
  uid: string,
  database: DatabaseLike = getFirestore() as unknown as DatabaseLike,
): Promise<{ claimId: string; expiresAt: number }> {
  if (!uid.trim()) throw new Error("Authenticated UID is required");
  const claimId = randomUUID();
  const expiresAt = Date.now() + CLAIM_TTL_MS;
  const walletRef = database.collection("wallets").doc(uid);
  const claimRef = database.collection("rewardedAdClaims").doc(claimId);
  await database.runTransaction(async (transaction) => {
    const walletSnapshot = await transaction.get(walletRef);
    requireCooldownComplete(walletSnapshot.data()?.adRewardLastClaimAt, Date.now());
    transaction.create(claimRef, {
      uid,
      status: "pending",
      createdAt: FieldValue.serverTimestamp(),
      expiresAt,
    });
  });
  return { claimId, expiresAt };
}

export async function getRewardedAdAvailability(
  uid: string,
  database: DatabaseLike = getFirestore() as unknown as DatabaseLike,
  now: () => number = () => Date.now(),
): Promise<RewardedAdAvailability> {
  if (!uid.trim()) throw new Error("Authenticated UID is required");
  const wallet = await database.collection("wallets").doc(uid).get();
  return availabilityFor(wallet.data()?.adRewardLastClaimAt, now());
}

export async function awardVerifiedAdReward(
  callback: RewardedAdCallback,
  database: DatabaseLike = getFirestore() as unknown as DatabaseLike,
  now: () => number = () => Date.now(),
): Promise<boolean> {
  const claimRef = database.collection("rewardedAdClaims").doc(callback.claimId);
  const walletRef = database.collection("wallets").doc(callback.uid);
  const transactionRef = walletRef.collection("transactions").doc(callback.transactionId);

  return database.runTransaction(async (transaction) => {
    const [claimSnapshot, walletSnapshot, rewardSnapshot] = await Promise.all([
      transaction.get(claimRef),
      transaction.get(walletRef),
      transaction.get(transactionRef),
    ]);
    if (rewardSnapshot.exists) return false;
    const claim = claimSnapshot.data();
    if (!claimSnapshot.exists || claim?.uid !== callback.uid) {
      throw new Error("Reward claim does not belong to callback user");
    }
    if (claim.status === "credited") return false;
    if (claim.status !== "pending" || typeof claim.expiresAt !== "number" || claim.expiresAt < now()) {
      throw new Error("Reward claim is expired or inactive");
    }
    const wallet = walletSnapshot.data();
    if (!walletSnapshot.exists || typeof wallet?.coins !== "number" ||
        !Number.isSafeInteger(wallet.coins) || wallet.coins < 0 ||
        typeof wallet.diamonds !== "number") {
      throw new Error("Wallet is not available for ad reward");
    }
    try {
      requireCooldownComplete(wallet.adRewardLastClaimAt, now());
    } catch (error) {
      if (!(error instanceof AdRewardCooldownError)) throw error;
      transaction.update(claimRef, {
        status: "expired",
        updatedAt: FieldValue.serverTimestamp(),
      });
      return false;
    }

    transaction.update(walletRef, {
      coins: wallet.coins + REWARD_COINS,
      adRewardLastClaimAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.create(transactionRef, {
      type: "credit",
      currency: "coins",
      amount: REWARD_COINS,
      reason: "rewarded_ad",
      createdAt: FieldValue.serverTimestamp(),
      adUnit: callback.adUnit,
      adTransactionId: callback.transactionId,
    });
    transaction.update(claimRef, {
      status: "credited",
      transactionId: callback.transactionId,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
}

export async function getRewardedAdClaimStatus(
  uid: string,
  claimId: string,
  database: DatabaseLike = getFirestore() as unknown as DatabaseLike,
): Promise<"pending" | "credited" | "expired"> {
  const snapshot = await database.collection("rewardedAdClaims").doc(claimId).get();
  const claim = snapshot.data();
  if (!snapshot.exists || claim?.uid !== uid) throw new Error("Reward claim unavailable");
  if (claim.status === "credited") return "credited";
  if (claim.status !== "pending" || typeof claim.expiresAt !== "number" || claim.expiresAt < Date.now()) {
    return "expired";
  }
  return "pending";
}


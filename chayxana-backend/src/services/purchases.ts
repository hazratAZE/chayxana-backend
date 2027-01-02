import { createHash } from "node:crypto";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getFirebaseApp } from "./firebase.js";
import { googlePlayStore, type PlayStore } from "./googlePlay.js";
import { initializeWallet, type WalletDatabaseLike } from "./wallet.js";

export const PURCHASES = "purchases";

export interface DiamondPack {
  diamonds: number;
  coins: number;
}

/**
 * What a product of the Play Console gives. Keep in sync with `diamondPacks` in
 * the Flutter app. Never lower a pack that may already have been paid for.
 */
export const DIAMOND_PACKS: Readonly<Record<string, DiamondPack>> = {
  diamonds_20: { diamonds: 20, coins: 2_000 },
  diamonds_50: { diamonds: 50, coins: 5_000 },
  diamonds_150: { diamonds: 150, coins: 15_000 },
  diamonds_320: { diamonds: 320, coins: 32_000 },
  diamonds_700: { diamonds: 700, coins: 70_000 },
  diamonds_1500: { diamonds: 1_500, coins: 150_000 },
};

export type PurchaseFailure =
  /** Google does not know the purchase, or it was cancelled. */
  | "invalid"
  /** Bought by another account of the game. */
  | "other_account";

export class PurchaseError extends Error {
  constructor(readonly reason: PurchaseFailure) {
    super(reason);
    this.name = "PurchaseError";
  }
}

export type PurchaseResult =
  | { status: "pending" }
  | ({ status: "granted" | "already_granted" } & DiamondPack);

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/**
 * Tells Google, and so us, which account an order belongs to without naming it.
 * The app computes the same in `PurchaseService.accountIdFor`.
 */
export const playAccountId = (uid: string) => sha256(uid);

function amountsOf(data: FirebaseFirestore.DocumentData | undefined): DiamondPack {
  const coins: unknown = data?.coins;
  const diamonds: unknown = data?.diamonds;
  for (const amount of [coins, diamonds]) {
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Wallet is not available for a purchase");
    }
  }
  return { coins: coins as number, diamonds: diamonds as number };
}

/**
 * Credits a pack bought on Google Play, once. Only Google decides whether it
 * was paid; the app merely passes the token on and may do so any number of times.
 * The pack is used up at Google last: if that fails, or the server stops before
 * it, the app sends the same purchase again and only this step is repeated.
 */
export async function redeemPurchase(
  input: { uid: string; productId: string; purchaseToken: string },
  dependencies: { firestore?: Firestore; store?: PlayStore } = {},
): Promise<PurchaseResult> {
  const { uid, productId, purchaseToken } = input;
  const pack = Object.hasOwn(DIAMOND_PACKS, productId) ? DIAMOND_PACKS[productId] : undefined;
  if (!uid || !pack || !purchaseToken) throw new PurchaseError("invalid");

  const store = dependencies.store ?? googlePlayStore;
  const purchase = await store.getPurchase(productId, purchaseToken);
  if (!purchase) throw new PurchaseError("invalid");
  if (purchase.purchaseState === 2) return { status: "pending" };
  // Packs are sold one at a time; anything else was not set up by us.
  if (purchase.purchaseState !== 0 || (purchase.quantity ?? 1) !== 1) throw new PurchaseError("invalid");
  const accountId = purchase.obfuscatedExternalAccountId;
  if (accountId && accountId !== playAccountId(uid)) throw new PurchaseError("other_account");

  const firestore = dependencies.firestore ?? getFirestore(getFirebaseApp());
  await initializeWallet(uid, firestore as unknown as WalletDatabaseLike);
  const walletRef = firestore.collection("wallets").doc(uid);
  const id = sha256(purchaseToken);
  const purchaseRef = firestore.collection(PURCHASES).doc(id);

  const isNew = await firestore.runTransaction(async (transaction) => {
    const [known, wallet] = await transaction.getAll(purchaseRef, walletRef);
    if (known.exists) {
      if (known.get("uid") !== uid) throw new PurchaseError("other_account");
      return false;
    }
    // Used up without a record of ours: not something this server has sold.
    if (purchase.consumptionState === 1) throw new PurchaseError("invalid");
    const balance = amountsOf(wallet.data());
    const createdAt = FieldValue.serverTimestamp();
    transaction.create(purchaseRef, {
      uid, productId, ...pack, orderId: purchase.orderId ?? null,
      isTest: purchase.purchaseType === 0, createdAt,
    });
    transaction.update(walletRef, {
      coins: balance.coins + pack.coins,
      diamonds: balance.diamonds + pack.diamonds,
      updatedAt: createdAt,
    });
    for (const currency of ["diamonds", "coins"] as const) {
      transaction.create(walletRef.collection("transactions").doc(`purchase-${id}-${currency}`), {
        type: "credit", currency, amount: pack[currency], reason: "purchase", productId, createdAt,
      });
    }
    return true;
  });

  if (purchase.consumptionState !== 1) await store.consume(productId, purchaseToken);
  return { status: isNew ? "granted" : "already_granted", ...pack };
}

/**
 * Takes the packs back whose money Google has returned, as far as they have not
 * been spent: a balance never goes below zero. Returns how many were new.
 */
export async function revokeRefundedPurchases(
  firestore: Firestore,
  store: PlayStore = googlePlayStore,
): Promise<number> {
  let revoked = 0;
  for (const { purchaseToken } of await store.listVoided()) {
    const id = sha256(purchaseToken);
    const purchaseRef = firestore.collection(PURCHASES).doc(id);
    try {
      const isNew = await firestore.runTransaction(async (transaction) => {
        const purchase = await transaction.get(purchaseRef);
        if (!purchase.exists || purchase.get("refundedAt")) return false;
        const createdAt = FieldValue.serverTimestamp();
        // Without an owner the account has been deleted, its wallet included.
        const uid: unknown = purchase.get("uid");
        const walletRef = typeof uid === "string" ? firestore.collection("wallets").doc(uid) : null;
        const wallet = walletRef ? await transaction.get(walletRef) : null;
        if (walletRef && wallet?.exists) {
          const balance = amountsOf(wallet.data());
          const taken = {
            coins: Math.min(balance.coins, purchase.get("coins")),
            diamonds: Math.min(balance.diamonds, purchase.get("diamonds")),
          };
          transaction.update(walletRef, {
            coins: balance.coins - taken.coins,
            diamonds: balance.diamonds - taken.diamonds,
            updatedAt: createdAt,
          });
          for (const currency of ["diamonds", "coins"] as const) {
            if (taken[currency] === 0) continue;
            transaction.create(walletRef.collection("transactions").doc(`purchase-refund-${id}-${currency}`), {
              type: "debit", currency, amount: taken[currency], reason: "purchase_refund",
              productId: purchase.get("productId"), createdAt,
            });
          }
        }
        transaction.update(purchaseRef, { refundedAt: createdAt });
        return true;
      });
      if (isNew) revoked++;
    } catch (error) {
      // The others must still be handled; this one is tried again.
      console.error(`[purchases] taking back ${id.slice(0, 12)} failed:`, error);
    }
  }
  return revoked;
}

const REFUND_CHECK_INTERVAL_MS = 6 * 60 * 60_000;

/** Google keeps the list for 30 days, so a sleeping server misses nothing. */
export function startRefundChecks(): void {
  let isRunning = false;
  const check = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      const revoked = await revokeRefundedPurchases(getFirestore(getFirebaseApp()));
      if (revoked > 0) console.log(`[purchases] ${revoked} refunded packs taken back`);
    } catch (error) {
      console.error("[purchases] refund check will be tried again:", error instanceof Error ? error.message : error);
    } finally {
      isRunning = false;
    }
  };
  void check();
  setInterval(() => void check(), REFUND_CHECK_INTERVAL_MS).unref();
}

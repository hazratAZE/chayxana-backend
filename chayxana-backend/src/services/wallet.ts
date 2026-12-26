import { FieldValue, getFirestore } from "firebase-admin/firestore";

export interface WalletTransactionLike {
  get(reference: object): Promise<{ exists: boolean }>;
  create(reference: object, data: Record<string, unknown>): void;
}

export interface WalletReferenceLike {
  collection(name: string): { doc(id: string): object };
}

/** Coins every player receives once, when their wallet is first created. */
export const WELCOME_BONUS_COINS = 250;

export interface WalletDatabaseLike {
  collection(name: string): { doc(uid: string): WalletReferenceLike };
  runTransaction<T>(
    updateFunction: (transaction: WalletTransactionLike) => Promise<T>,
  ): Promise<T>;
}

export interface WalletInitializationResult {
  created: boolean;
}

/** Create a wallet with the welcome bonus once. Existing balances are never overwritten. */
export async function initializeWallet(
  uid: string,
  database: WalletDatabaseLike = getFirestore() as unknown as WalletDatabaseLike,
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
): Promise<WalletInitializationResult> {
  if (typeof uid !== "string" || uid.trim().length === 0) {
    throw new Error("A verified Firebase UID is required");
  }

  const reference = database.collection("wallets").doc(uid);
  const created = await database.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (snapshot.exists) return false;

    const timestamp = serverTimestamp();
    transaction.create(reference, {
      coins: WELCOME_BONUS_COINS,
      diamonds: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    transaction.create(reference.collection("transactions").doc("welcome-bonus"), {
      type: "credit",
      currency: "coins",
      amount: WELCOME_BONUS_COINS,
      reason: "welcome_bonus",
      createdAt: timestamp,
    });
    return true;
  });

  return { created };
}


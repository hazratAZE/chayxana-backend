import { FieldValue, getFirestore } from "firebase-admin/firestore";

export interface WalletTransactionLike {
  get(reference: object): Promise<{ exists: boolean }>;
  create(reference: object, data: Record<string, unknown>): void;
}

export interface WalletDatabaseLike {
  collection(name: string): { doc(uid: string): object };
  runTransaction<T>(
    updateFunction: (transaction: WalletTransactionLike) => Promise<T>,
  ): Promise<T>;
}

export interface WalletInitializationResult {
  created: boolean;
}

/** Create a zero wallet once. Existing balances are never overwritten. */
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
      coins: 0,
      diamonds: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    return true;
  });

  return { created };
}


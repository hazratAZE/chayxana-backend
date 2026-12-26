import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { initializeWallet, type WalletDatabaseLike } from "./wallet.js";

/** Sent to clients as the join error message, so Flutter can recognise it. */
export const INSUFFICIENT_BALANCE = "INSUFFICIENT_BALANCE";

export class InsufficientBalanceError extends Error {
  constructor() {
    super(INSUFFICIENT_BALANCE);
    this.name = "InsufficientBalanceError";
  }
}

export interface RoomStake {
  uid: string;
  roomId: string;
  sessionId: string;
  amount: number;
}

export interface StakeLedger {
  charge(stake: RoomStake): Promise<void>;
  /** Returns false when there is nothing left to refund. */
  refund(stake: RoomStake): Promise<boolean>;
}

interface SnapshotLike {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

interface DocumentReferenceLike {
  collection(name: string): { doc(id: string): DocumentReferenceLike };
}

interface TransactionLike {
  get(reference: DocumentReferenceLike): Promise<SnapshotLike>;
  create(reference: DocumentReferenceLike, data: Record<string, unknown>): void;
  update(reference: DocumentReferenceLike, data: Record<string, unknown>): void;
}

export interface StakeDatabaseLike {
  collection(name: string): { doc(id: string): DocumentReferenceLike };
  runTransaction<T>(update: (transaction: TransactionLike) => Promise<T>): Promise<T>;
}

function references(stake: RoomStake, database: StakeDatabaseLike) {
  if (!stake.uid.trim() || !stake.roomId || !stake.sessionId ||
      !Number.isSafeInteger(stake.amount) || stake.amount <= 0) {
    throw new Error("Invalid room stake");
  }
  const wallet = database.collection("wallets").doc(stake.uid);
  const transactions = wallet.collection("transactions");
  const id = `domino365-stake-${stake.roomId}-${stake.sessionId}`;
  return {
    wallet,
    debit: transactions.doc(id),
    refund: transactions.doc(`${id}-refund`),
  };
}

function coinsOf(snapshot: SnapshotLike): number {
  const coins = snapshot.data()?.coins;
  if (typeof coins !== "number" || !Number.isSafeInteger(coins) || coins < 0) {
    throw new Error("Wallet is not available for room stake");
  }
  return coins;
}

/** Atomically takes the stake once per seat; the balance never goes negative. */
export async function chargeRoomStake(
  stake: RoomStake,
  database: StakeDatabaseLike = getFirestore() as unknown as StakeDatabaseLike,
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
): Promise<void> {
  const refs = references(stake, database);
  // Covers a first login whose wallet request has not succeeded yet.
  await initializeWallet(
    stake.uid,
    database as unknown as WalletDatabaseLike,
    serverTimestamp,
  );
  await database.runTransaction(async (transaction) => {
    const [wallet, debit] = await Promise.all([
      transaction.get(refs.wallet),
      transaction.get(refs.debit),
    ]);
    if (debit.exists) return;
    const coins = coinsOf(wallet);
    if (coins < stake.amount) throw new InsufficientBalanceError();

    const timestamp = serverTimestamp();
    transaction.update(refs.wallet, {
      coins: coins - stake.amount,
      updatedAt: timestamp,
    });
    transaction.create(refs.debit, {
      type: "debit",
      currency: "coins",
      amount: stake.amount,
      reason: "domino365_stake",
      roomId: stake.roomId,
      createdAt: timestamp,
    });
  });
}

/** Gives a charged stake back at most once. Safe to call if nothing was charged. */
export async function refundRoomStake(
  stake: RoomStake,
  database: StakeDatabaseLike = getFirestore() as unknown as StakeDatabaseLike,
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
): Promise<boolean> {
  const refs = references(stake, database);
  return database.runTransaction(async (transaction) => {
    const [wallet, debit, refund] = await Promise.all([
      transaction.get(refs.wallet),
      transaction.get(refs.debit),
      transaction.get(refs.refund),
    ]);
    if (!debit.exists || refund.exists) return false;

    const timestamp = serverTimestamp();
    transaction.update(refs.wallet, {
      coins: coinsOf(wallet) + stake.amount,
      updatedAt: timestamp,
    });
    transaction.create(refs.refund, {
      type: "credit",
      currency: "coins",
      amount: stake.amount,
      reason: "domino365_stake_refund",
      roomId: stake.roomId,
      createdAt: timestamp,
    });
    return true;
  });
}

const firestoreLedger: StakeLedger = {
  charge: (stake) => chargeRoomStake(stake),
  refund: (stake) => refundRoomStake(stake),
};
let customLedger: StakeLedger | null = null;

/** Replaces Firestore in tests. Must stay null in production. */
export function setStakeLedger(ledger: StakeLedger | null): void {
  customLedger = ledger;
}

export function getStakeLedger(): StakeLedger {
  return customLedger ?? firestoreLedger;
}

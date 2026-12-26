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
  /** Pays a winner; returns false when the seat was already settled. */
  payPrize(stake: RoomStake): Promise<boolean>;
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
    settlement: transactions.doc(`${id}-settlement`),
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

/**
 * Credits a charged seat at most once, as either a refund or a prize: both use
 * the same record, so one seat can never receive the two. Safe to retry.
 */
async function settleRoomStake(
  stake: RoomStake,
  amount: number,
  reason: string,
  database: StakeDatabaseLike,
  serverTimestamp: () => unknown,
): Promise<boolean> {
  const refs = references(stake, database);
  return database.runTransaction(async (transaction) => {
    const [wallet, debit, settlement] = await Promise.all([
      transaction.get(refs.wallet),
      transaction.get(refs.debit),
      transaction.get(refs.settlement),
    ]);
    if (!debit.exists || settlement.exists) return false;

    const timestamp = serverTimestamp();
    transaction.update(refs.wallet, {
      coins: coinsOf(wallet) + amount,
      updatedAt: timestamp,
    });
    transaction.create(refs.settlement, {
      type: "credit",
      currency: "coins",
      amount,
      reason,
      roomId: stake.roomId,
      createdAt: timestamp,
    });
    return true;
  });
}

/** Gives a charged stake back. */
export function refundRoomStake(
  stake: RoomStake,
  database: StakeDatabaseLike = getFirestore() as unknown as StakeDatabaseLike,
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
): Promise<boolean> {
  return settleRoomStake(
    stake, stake.amount, "domino365_stake_refund", database, serverTimestamp,
  );
}

/**
 * All four seats stake the same amount, bots included, and the two winners
 * split the pot. A winning bot's half is not paid to anyone.
 */
export function prizePerWinner(stakeAmount: number): number {
  return (stakeAmount * 4) / 2;
}

/** Pays one winner's half of the pot. */
export function payRoomPrize(
  stake: RoomStake,
  database: StakeDatabaseLike = getFirestore() as unknown as StakeDatabaseLike,
  serverTimestamp: () => unknown = () => FieldValue.serverTimestamp(),
): Promise<boolean> {
  return settleRoomStake(
    stake, prizePerWinner(stake.amount), "domino365_win", database, serverTimestamp,
  );
}

const firestoreLedger: StakeLedger = {
  charge: (stake) => chargeRoomStake(stake),
  refund: (stake) => refundRoomStake(stake),
  payPrize: (stake) => payRoomPrize(stake),
};
let customLedger: StakeLedger | null = null;

/** Replaces Firestore in tests. Must stay null in production. */
export function setStakeLedger(ledger: StakeLedger | null): void {
  customLedger = ledger;
}

export function getStakeLedger(): StakeLedger {
  return customLedger ?? firestoreLedger;
}

import { ColyseusTestServer, boot } from "@colyseus/testing";
import { createAppConfig } from "../src/app.config.js";
import { setPlayerLevelLoader } from "../src/services/domino365Stats.js";
import { setTokenVerifier, type TokenVerifier } from "../src/services/firebase.js";
import {
  InsufficientBalanceError,
  setStakeLedger,
  prizePerWinner,
  type RoomStake,
} from "../src/services/roomStakes.js";

/** Levels by uid; everybody else is on level 1. */
export const testLevels = new Map<string, number>();
setPlayerLevelLoader(async (uid) => testLevels.get(uid) ?? 1);

/** In-memory balances; players without an entry can afford any stake. */
export const testBalances = new Map<string, number>();
const balanceOf = (uid: string) => testBalances.get(uid) ?? 1_000_000;

/** Who lost the stake, in this order. */
export const testForfeits: string[] = [];

export function resetMockLedger(): void {
  testForfeits.length = 0;
  testBalances.clear();
  testLevels.clear();
  setStakeLedger({
    charge: async ({ uid, amount }: RoomStake) => {
      if (balanceOf(uid) < amount) throw new InsufficientBalanceError();
      testBalances.set(uid, balanceOf(uid) - amount);
    },
    refund: async ({ uid, amount }: RoomStake) => {
      testBalances.set(uid, balanceOf(uid) + amount);
      return true;
    },
    forfeit: async (stake: RoomStake) => { testForfeits.push(stake.uid); },
    payPrize: async ({ uid, amount }: RoomStake) => {
      testBalances.set(uid, balanceOf(uid) + prizePerWinner(amount));
      return true;
    },
  });
}

// Tests start games immediately unless they are about the countdown itself.
process.env.DOMINO365_START_COUNTDOWN_MS = "0";
// Likewise, passes take no time unless a test is about showing them.
process.env.DOMINO365_PASS_SHOWN_MS = "0";

let testServer: ColyseusTestServer<any> | null = null;
let mockCounter = 0;

export const defaultMockVerifier: TokenVerifier = async (token, options) => {
  if (token === "invalid-token") {
    throw new Error("Invalid mock token");
  }

  if (token && token.startsWith("mock-token-")) {
    return {
      uid: token.replace("mock-token-", "uid-"),
      name: typeof options?.name === "string" ? options.name : undefined,
    };
  }

  // Mövcud testlərdə token ötürülmədikdə hər qoşulma üçün unikal mock UID yaradır
  mockCounter++;
  return {
    uid: `mock-uid-${mockCounter}`,
    name: typeof options?.name === "string" ? options.name : undefined,
  };
};

/** Presses "ready" for every human; the game starts once all four seats are ready. */
export function readyUp(clients: Array<{ send(type: string): void }>): void {
  for (const client of clients) client.send("ready");
}

export function resetMockAuth(): void {
  setTokenVerifier(defaultMockVerifier);
}

export async function getTestServer(): Promise<ColyseusTestServer<any>> {
  if (!testServer) {
    setTokenVerifier(defaultMockVerifier);
    resetMockLedger();
    testServer = await boot(createAppConfig(true));
  }
  return testServer;
}

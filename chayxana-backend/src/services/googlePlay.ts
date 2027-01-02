import { GoogleAuth } from "google-auth-library";

const PACKAGE_NAME = "com.totalpath.app";
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE_NAME}/purchases`;
const TIMEOUT_MS = 15_000;

/** The parts of Google's `ProductPurchase` that matter here. */
export interface PlayPurchase {
  orderId?: string;
  /** 0: purchased, 1: cancelled, 2: pending. */
  purchaseState?: number;
  /** 0: not yet consumed, 1: consumed. */
  consumptionState?: number;
  /** Only set outside the usual flow; 0 is a free purchase of a license tester. */
  purchaseType?: number;
  /** What the app handed over with the order: see `playAccountId`. */
  obfuscatedExternalAccountId?: string;
  quantity?: number;
}

export interface VoidedPlayPurchase {
  purchaseToken: string;
  orderId?: string;
}

export interface PlayStore {
  /** Null when Google does not know the purchase. */
  getPurchase(productId: string, purchaseToken: string): Promise<PlayPurchase | null>;
  /** Uses the pack up, which also confirms the order and lets it be bought again. */
  consume(productId: string, purchaseToken: string): Promise<void>;
  /** Orders of the last 30 days whose money was given back. */
  listVoided(): Promise<VoidedPlayPurchase[]>;
}

/**
 * The Firebase service account is used unless GOOGLE_PLAY_SERVICE_ACCOUNT_JSON
 * names another one. Either has to be invited in the Play Console.
 */
function readCredentials(env: NodeJS.ProcessEnv = process.env): Record<string, string> | undefined {
  const raw = (env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON || env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
  if (!raw) return undefined;
  try {
    return JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf-8"));
  } catch {
    // Never the text itself: it is a secret.
    throw new Error("Invalid Google Play service account configuration");
  }
}

let auth: GoogleAuth | null = null;

async function request(path: string, method: "GET" | "POST" = "GET"): Promise<Response> {
  auth ??= new GoogleAuth({
    credentials: readCredentials(),
    scopes: ["https://www.googleapis.com/auth/androidpublisher"],
  });
  const token = await auth.getAccessToken();
  return fetch(`${API}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** Without the address, which contains the purchase token. */
function failure(action: string, response: Response): Error {
  return new Error(`Google Play ${action} failed with status ${response.status}`);
}

const purchasePath = (productId: string, purchaseToken: string) =>
  `products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;

export const googlePlayStore: PlayStore = {
  async getPurchase(productId, purchaseToken) {
    const response = await request(purchasePath(productId, purchaseToken));
    // Made up, of another app, or for another product.
    if ([400, 404, 410].includes(response.status)) return null;
    if (!response.ok) throw failure("purchase check", response);
    return await response.json() as PlayPurchase;
  },

  async consume(productId, purchaseToken) {
    const response = await request(`${purchasePath(productId, purchaseToken)}:consume`, "POST");
    if (!response.ok) throw failure("consumption", response);
  },

  async listVoided() {
    const voided: VoidedPlayPurchase[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ maxResults: "1000", ...(pageToken ? { token: pageToken } : {}) });
      const response = await request(`voidedpurchases?${query}`);
      if (!response.ok) throw failure("refund list", response);
      const page = await response.json() as {
        voidedPurchases?: VoidedPlayPurchase[];
        tokenPagination?: { nextPageToken?: string };
      };
      voided.push(...page.voidedPurchases ?? []);
      pageToken = page.tokenPagination?.nextPageToken;
    } while (pageToken);
    return voided;
  },
};

import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import { DIAMOND_PACKS, PurchaseError, redeemPurchase, type PurchaseResult } from "../services/purchases.js";

export interface PurchaseRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  redeem?: (input: { uid: string; productId: string; purchaseToken: string }) => Promise<PurchaseResult>;
}

export function registerPurchaseRoutes(
  app: Application,
  dependencies: PurchaseRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const redeem = dependencies.redeem ?? redeemPurchase;

  app.post("/api/purchases/google-play", async (request: Request, response: Response): Promise<void> => {
    const match = /^Bearer\s+(.+)$/i.exec(request.get("authorization") ?? "");
    if (!match) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }
    let uid: string;
    try {
      uid = (await verify(match[1])).uid;
    } catch {
      response.status(401).json({ error: "Invalid authentication token" });
      return;
    }
    if (!uid?.trim()) {
      response.status(401).json({ error: "Invalid authenticated user" });
      return;
    }

    const productId: unknown = request.body?.productId;
    const purchaseToken: unknown = request.body?.purchaseToken;
    if (typeof productId !== "string" || !Object.hasOwn(DIAMOND_PACKS, productId) ||
        typeof purchaseToken !== "string" || !/^[\w.~-]{1,2000}$/.test(purchaseToken)) {
      response.status(400).json({ error: "Invalid productId or purchaseToken" });
      return;
    }

    try {
      const result = await redeem({ uid, productId, purchaseToken });
      response.status(result.status === "pending" ? 202 : 200).json(result);
    } catch (error) {
      if (error instanceof PurchaseError) {
        response.status(409).json({ error: error.reason });
        return;
      }
      // The app keeps the purchase open and sends it again.
      console.error("Purchase check failed:", error instanceof Error ? error.message : error);
      response.status(503).json({ error: "Could not check the purchase" });
    }
  });
}

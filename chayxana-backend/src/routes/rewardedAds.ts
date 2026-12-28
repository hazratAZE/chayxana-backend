import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import {
  AdRewardCooldownError,
  awardVerifiedAdReward,
  awardDebugAdReward,
  createRewardedAdClaim,
  getRewardedAdAvailability,
  getRewardedAdClaimStatus,
  verifyAdMobRewardCallback,
} from "../services/rewardedAdRewards.js";

function safeFailureCode(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  const knownReasons = new Set([
    "AdMob verification keys unavailable",
    "AdMob verification keys are invalid",
    "Incomplete AdMob callback",
    "Unknown AdMob signing key",
    "Invalid AdMob callback signature",
    "Invalid AdMob callback identity",
    "Unexpected AdMob reward configuration",
    "AdMob ad unit is not configured for rewards",
    "Reward claim does not belong to callback user",
    "Reward claim is expired or inactive",
    "Wallet is not available for ad reward",
    "Ad reward cooldown active",
  ]);
  if (knownReasons.has(error.message)) return error.message.replaceAll(" ", "_");
  const code = (error as Error & { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_-]{1,48}$/i.test(code)
      ? `service_${code}`
      : "unexpected_service_error";
}

export interface RewardedAdRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  createClaim?: (uid: string) => Promise<{ claimId: string; expiresAt: number }>;
  status?: (uid: string, claimId: string) => Promise<"pending" | "credited" | "expired">;
  availability?: (uid: string) => Promise<{
    canClaim: boolean;
    nextAvailableAt: number | null;
    remainingSeconds: number;
  }>;
  processCallback?: (rawQuery: string) => Promise<boolean>;
  debugGrant?: (uid: string, requestId: string) => Promise<boolean>;
  /** Gives Coins without an ad, so it is off unless asked for. */
  enableDebugGrant?: boolean;
}

export function registerRewardedAdRoutes(
  app: Application,
  dependencies: RewardedAdRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const createClaim = dependencies.createClaim ?? createRewardedAdClaim;
  const status = dependencies.status ?? getRewardedAdClaimStatus;
  const availability = dependencies.availability ?? getRewardedAdAvailability;
  const processCallback = dependencies.processCallback ?? (async (rawQuery) => {
    const callback = await verifyAdMobRewardCallback(rawQuery);
    return awardVerifiedAdReward(callback);
  });
  const debugGrant = dependencies.debugGrant ?? awardDebugAdReward;
  const enableDebugGrant = dependencies.enableDebugGrant ?? false;

  async function authenticatedUid(request: Request, response: Response): Promise<string | null> {
    const authorization = request.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match) {
      response.status(401).json({ error: "Authentication required" });
      return null;
    }
    try {
      const user = await verify(match[1]);
      if (!user.uid?.trim()) {
        response.status(401).json({ error: "Invalid authenticated user" });
        return null;
      }
      return user.uid;
    } catch {
      response.status(401).json({ error: "Invalid authentication token" });
      return null;
    }
  }

  app.post("/api/rewards/ads/session", async (request, response): Promise<void> => {
    const uid = await authenticatedUid(request, response);
    if (!uid) return;
    try {
      response.status(201).json(await createClaim(uid));
    } catch (error) {
      if (error instanceof AdRewardCooldownError) {
        response.status(429).json(error.availability);
        return;
      }
      console.warn(`[RewardedAds.session] failed reason=${safeFailureCode(error)}`);
      response.status(500).json({ error: "Could not start ad reward" });
    }
  });

  app.get("/api/rewards/ads/availability", async (request, response): Promise<void> => {
    const uid = await authenticatedUid(request, response);
    if (!uid) return;
    try {
      response.status(200).json(await availability(uid));
    } catch (error) {
      console.warn(`[RewardedAds.availability] failed reason=${safeFailureCode(error)}`);
      response.status(500).json({ error: "Could not load ad reward availability" });
    }
  });

  app.get("/api/rewards/ads/status", async (request, response): Promise<void> => {
    const uid = await authenticatedUid(request, response);
    if (!uid) return;
    const claimId = request.query.claimId;
    if (typeof claimId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(claimId)) {
      response.status(400).json({ error: "Invalid reward claim" });
      return;
    }
    try {
      response.status(200).json({ status: await status(uid, claimId) });
    } catch (error) {
      console.warn(`[RewardedAds.status] failed reason=${safeFailureCode(error)}`);
      response.status(404).json({ error: "Reward claim unavailable" });
    }
  });

  app.get("/api/rewards/ads/ssv", async (request, response): Promise<void> => {
    const originalUrl = request.originalUrl;
    const queryIndex = originalUrl.indexOf("?");
    if (queryIndex < 0) {
      response.status(400).send("Invalid callback");
      return;
    }
    try {
      await processCallback(originalUrl.slice(queryIndex + 1));
      response.status(200).send("OK");
    } catch (error) {
      // Non-200 response lets AdMob retry temporary verifier / Firestore failures.
      console.warn(`[RewardedAds.ssv] failed reason=${safeFailureCode(error)}`);
      response.status(500).send("Callback processing failed");
    }
  });

  if (enableDebugGrant) {
    app.post("/api/rewards/ads/debug-grant", async (request, response): Promise<void> => {
      const uid = await authenticatedUid(request, response);
      if (!uid) return;
      const requestId = request.query.requestId;
      if (typeof requestId !== "string" || !/^[A-Fa-f0-9]{32}$/.test(requestId)) {
        response.status(400).json({ error: "Invalid debug reward request" });
        return;
      }
      try {
        await debugGrant(uid, requestId);
        response.status(200).json({ credited: true, coinsAwarded: 50 });
      } catch (error) {
        if (error instanceof AdRewardCooldownError) {
          response.status(429).json(error.availability);
          return;
        }
        console.warn(`[RewardedAds.debugGrant] failed reason=${safeFailureCode(error)}`);
        response.status(500).json({ error: "Could not grant debug reward" });
      }
    });
  }
}

import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import {
  claimDailyReward,
  DailyRewardCooldownError,
  DailyRewardWalletMissingError,
  getDailyRewardStatus,
  type DailyRewardClaimResult,
  type DailyRewardStatus,
} from "../services/dailyRewards.js";

export interface DailyRewardRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  status?: (uid: string) => Promise<DailyRewardStatus>;
  claim?: (uid: string) => Promise<DailyRewardClaimResult>;
}

export function registerDailyRewardRoutes(
  app: Application,
  dependencies: DailyRewardRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const status = dependencies.status ?? getDailyRewardStatus;
  const claim = dependencies.claim ?? claimDailyReward;

  async function authenticatedUid(
    request: Request,
    response: Response,
  ): Promise<string | null> {
    const authorization = request.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match) {
      response.status(401).json({ error: "Authentication required" });
      return null;
    }
    try {
      const user = await verify(match[1]);
      if (!user.uid || !user.uid.trim()) {
        response.status(401).json({ error: "Invalid authenticated user" });
        return null;
      }
      return user.uid;
    } catch {
      response.status(401).json({ error: "Invalid authentication token" });
      return null;
    }
  }

  app.get("/api/rewards/daily/status", async (request, response): Promise<void> => {
    const uid = await authenticatedUid(request, response);
    if (!uid) return;
    try {
      response.status(200).json(await status(uid));
    } catch {
      response.status(500).json({ error: "Daily reward status failed" });
    }
  });

  app.post("/api/rewards/daily/claim", async (request, response): Promise<void> => {
    const uid = await authenticatedUid(request, response);
    if (!uid) return;
    try {
      response.status(200).json(await claim(uid));
    } catch (error) {
      if (error instanceof DailyRewardCooldownError) {
        response.status(429).json({
          claimed: false,
          claimedStep: null,
          coinsAwarded: 0,
          ...error.status,
        });
        return;
      }
      if (error instanceof DailyRewardWalletMissingError) {
        response.status(409).json({ error: "Wallet is not initialized" });
        return;
      }
      response.status(500).json({ error: "Daily reward claim failed" });
    }
  });
}

import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import {
  initializeWallet,
  type WalletInitializationResult,
} from "../services/wallet.js";

export interface WalletRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  initialize?: (uid: string) => Promise<WalletInitializationResult>;
}

export function registerWalletRoutes(
  app: Application,
  dependencies: WalletRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const initialize = dependencies.initialize ?? initializeWallet;

  app.post(
    "/api/wallet/initialize",
    async (request: Request, response: Response): Promise<void> => {
      const authorization = request.get("authorization") ?? "";
      const match = /^Bearer\s+(.+)$/i.exec(authorization);
      if (!match) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      let user: AuthUser;
      try {
        user = await verify(match[1]);
      } catch {
        response.status(401).json({ error: "Invalid authentication token" });
        return;
      }

      if (!user.uid || user.uid.trim().length === 0) {
        response.status(401).json({ error: "Invalid authenticated user" });
        return;
      }

      try {
        const result = await initialize(user.uid);
        response.status(200).json({ ok: true, created: result.created });
      } catch {
        response.status(500).json({ error: "Wallet initialization failed" });
      }
    },
  );
}


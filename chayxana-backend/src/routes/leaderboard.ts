import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import {
  getDomino365Leaderboard,
  type Domino365LeaderboardResult,
  type LeaderboardPeriod,
} from "../services/domino365Leaderboard.js";

export interface LeaderboardRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  fetchDomino365?: (options: {
    period: LeaderboardPeriod;
    limit?: number;
    uid?: string;
  }) => Promise<Domino365LeaderboardResult>;
}

function parsePeriod(raw: unknown): LeaderboardPeriod | null {
  if (raw === undefined || raw === "") return "weekly";
  if (raw === "weekly" || raw === "all_time") return raw;
  return null;
}

function parseLimit(raw: unknown): number | null {
  if (raw === undefined || raw === "") return 20;
  if (typeof raw !== "string") return null;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  if (parsed < 1 || parsed > 50) return null;
  return parsed;
}

export function registerLeaderboardRoutes(
  app: Application,
  dependencies: LeaderboardRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const fetchDomino365 = dependencies.fetchDomino365 ?? getDomino365Leaderboard;

  app.get(
    "/api/leaderboard/domino365",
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

      const period = parsePeriod(request.query.period);
      if (!period) {
        response.status(400).json({ error: "Invalid leaderboard period" });
        return;
      }

      const limit = parseLimit(request.query.limit);
      if (limit === null) {
        response.status(400).json({ error: "Invalid leaderboard limit" });
        return;
      }

      try {
        const result = await fetchDomino365({ period, limit, uid: user.uid.trim() });
        response.status(200).json(result);
      } catch {
        response.status(500).json({ error: "Failed to load leaderboard" });
      }
    },
  );
}

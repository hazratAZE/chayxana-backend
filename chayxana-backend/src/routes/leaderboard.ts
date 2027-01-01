import type { Application, Request, Response } from "express";
import {
  DOMINO101_ROOM_TYPE,
  DOMINO365_ROOM_TYPE,
  type DominoRoomType,
} from "../rooms/Domino365RoomListing.js";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import {
  getDomino365Leaderboard,
  type Domino365LeaderboardResult,
  type LeaderboardPeriod,
} from "../services/domino365Leaderboard.js";
import { getGiftLeaderboard, type GiftLeaderboardResult } from "../services/giftLeaderboard.js";

export interface LeaderboardRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  fetchDomino365?: (options: {
    game?: DominoRoomType;
    period: LeaderboardPeriod;
    limit?: number;
    uid?: string;
  }) => Promise<Domino365LeaderboardResult>;
  fetchGifts?: (options: { limit: number; uid: string }) => Promise<GiftLeaderboardResult>;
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

  const fetchGifts = dependencies.fetchGifts ?? getGiftLeaderboard;

  /** The signed-in player; null when the request was already refused. */
  async function authenticate(request: Request, response: Response): Promise<string | null> {
    const match = /^Bearer\s+(.+)$/i.exec(request.get("authorization") ?? "");
    if (!match) {
      response.status(401).json({ error: "Authentication required" });
      return null;
    }
    let user: AuthUser;
    try {
      user = await verify(match[1]);
    } catch {
      response.status(401).json({ error: "Invalid authentication token" });
      return null;
    }
    if (!user.uid || user.uid.trim().length === 0) {
      response.status(401).json({ error: "Invalid authenticated user" });
      return null;
    }
    return user.uid.trim();
  }

  for (const game of [DOMINO365_ROOM_TYPE, DOMINO101_ROOM_TYPE]) app.get(
    `/api/leaderboard/${game}`,
    async (request: Request, response: Response): Promise<void> => {
      const uid = await authenticate(request, response);
      if (uid === null) return;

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
        const result = await fetchDomino365({ game, period, limit, uid });
        response.status(200).json(result);
      } catch {
        response.status(500).json({ error: "Failed to load leaderboard" });
      }
    },
  );

  app.get("/api/leaderboard/gifts", async (request: Request, response: Response): Promise<void> => {
    const uid = await authenticate(request, response);
    if (uid === null) return;
    const limit = parseLimit(request.query.limit);
    if (limit === null) {
      response.status(400).json({ error: "Invalid leaderboard limit" });
      return;
    }
    try {
      response.status(200).json(await fetchGifts({ limit, uid }));
    } catch (error) {
      console.error("Gift leaderboard failed:", error);
      response.status(500).json({ error: "Failed to load leaderboard" });
    }
  });
}

import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import {
  NotAtTableError, REPORT_REASONS, reportPlayer, type PlayerReportInput,
} from "../services/playerReports.js";

export interface PlayerReportRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  report?: (input: PlayerReportInput) => Promise<void>;
}

function isDocumentId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128 &&
    !value.includes("/") && value !== "." && value !== ".." && !/^__.*__$/.test(value);
}

export function registerPlayerReportRoutes(
  app: Application,
  dependencies: PlayerReportRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const report = dependencies.report ?? reportPlayer;

  app.post("/api/players/reports", async (request: Request, response: Response): Promise<void> => {
    const match = /^Bearer\s+(.+)$/i.exec(request.get("authorization") ?? "");
    if (!match) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }
    let reporterUid: string;
    try {
      reporterUid = (await verify(match[1])).uid;
    } catch {
      response.status(401).json({ error: "Invalid authentication token" });
      return;
    }
    if (!reporterUid?.trim()) {
      response.status(401).json({ error: "Invalid authenticated user" });
      return;
    }

    const reportedUid: unknown = request.body?.reportedUid;
    const roomId: unknown = request.body?.roomId;
    const reason = REPORT_REASONS.find((known) => known === request.body?.reason);
    if (!isDocumentId(reportedUid) || reportedUid === reporterUid || !reason ||
        (roomId !== undefined && !isDocumentId(roomId))) {
      response.status(400).json({ error: "Invalid report" });
      return;
    }

    try {
      await report({ reporterUid, reportedUid, reason, ...(isDocumentId(roomId) ? { roomId } : {}) });
      response.status(200).json({ reported: true });
    } catch (error) {
      if (error instanceof NotAtTableError) {
        response.status(409).json({ error: "not_in_room" });
        return;
      }
      console.error("Player report failed:", error);
      response.status(500).json({ error: "Could not save report" });
    }
  });
}

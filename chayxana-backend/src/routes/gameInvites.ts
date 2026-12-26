import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import { GameInviteError, sendGameInvite, type GameInviteInput } from "../services/gameInvites.js";

export interface GameInviteRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  send?: (input: GameInviteInput) => Promise<void>;
}

function isDocumentId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128 &&
    !value.includes("/") && value !== "." && value !== ".." && !/^__.*__$/.test(value);
}

export function registerGameInviteRoutes(
  app: Application,
  dependencies: GameInviteRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const send = dependencies.send ?? sendGameInvite;

  app.post("/api/games/invites", async (request: Request, response: Response): Promise<void> => {
    const match = /^Bearer\s+(.+)$/i.exec(request.get("authorization") ?? "");
    if (!match) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }
    let senderUid: string;
    try {
      senderUid = (await verify(match[1])).uid;
    } catch {
      response.status(401).json({ error: "Invalid authentication token" });
      return;
    }
    if (!senderUid?.trim()) {
      response.status(401).json({ error: "Invalid authenticated user" });
      return;
    }

    const recipientUid: unknown = request.body?.recipientUid;
    const roomId: unknown = request.body?.roomId;
    if (!isDocumentId(recipientUid) || recipientUid === senderUid || !isDocumentId(roomId)) {
      response.status(400).json({ error: "Invalid recipientUid or roomId" });
      return;
    }

    try {
      await send({ senderUid, recipientUid, roomId });
      response.status(202).json({ accepted: true });
    } catch (error) {
      if (error instanceof GameInviteError) {
        response.status(409).json({ error: error.reason });
        return;
      }
      console.error("Game invite failed:", error);
      response.status(500).json({ error: "Could not send invite" });
    }
  });
}

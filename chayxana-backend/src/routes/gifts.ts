import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import { GiftError, sendGift, type GiftInput } from "../services/gifts.js";

export interface GiftRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  send?: (input: GiftInput) => Promise<void>;
}

function isDocumentId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128 &&
    !value.includes("/") && value !== "." && value !== ".." && !/^__.*__$/.test(value);
}

export function registerGiftRoutes(app: Application, dependencies: GiftRouteDependencies = {}): void {
  const verify = dependencies.verify ?? verifyToken;
  const send = dependencies.send ?? sendGift;

  app.post("/api/gifts", async (request: Request, response: Response): Promise<void> => {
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
    const giftId: unknown = request.body?.giftId;
    const price: unknown = request.body?.price;
    const messageId: unknown = request.body?.messageId;
    const roomId: unknown = request.body?.roomId;
    if (!isDocumentId(recipientUid) || recipientUid === senderUid || typeof giftId !== "string" ||
        typeof price !== "number" || !isDocumentId(messageId) ||
        (roomId !== undefined && !isDocumentId(roomId))) {
      response.status(400).json({ error: "Invalid gift" });
      return;
    }

    try {
      await send({ senderUid, recipientUid, giftId, price, messageId, ...(isDocumentId(roomId) ? { roomId } : {}) });
      response.status(200).json({ sent: true });
    } catch (error) {
      if (error instanceof GiftError) {
        response.status(409).json({ error: error.reason });
        return;
      }
      console.error("Gift failed:", error);
      response.status(500).json({ error: "Could not send gift" });
    }
  });
}

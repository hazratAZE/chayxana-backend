import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import { ChatMessageNotFoundError, notifyChatMessage } from "../services/chatMessageNotifications.js";

export interface ChatMessageRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  notify?: (input: { senderUid: string; recipientUid: string; messageId: string }) => Promise<void>;
}

function isDocumentId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 128 &&
    !value.includes("/") && value !== "." && value !== ".." && !/^__.*__$/.test(value);
}

export function registerChatMessageRoutes(
  app: Application,
  dependencies: ChatMessageRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const notify = dependencies.notify ?? notifyChatMessage;

  app.post("/api/chats/messages/notify", async (request: Request, response: Response): Promise<void> => {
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
    const messageId: unknown = request.body?.messageId;
    if (!isDocumentId(recipientUid) || recipientUid === senderUid || !isDocumentId(messageId)) {
      response.status(400).json({ error: "Invalid recipientUid or messageId" });
      return;
    }

    try {
      await notify({ senderUid, recipientUid, messageId });
      response.status(202).json({ accepted: true });
    } catch (error) {
      if (error instanceof ChatMessageNotFoundError) {
        response.status(404).json({ error: "Chat message not found" });
        return;
      }
      console.error("Chat message push failed:", error);
      response.status(500).json({ error: "Could not send notification" });
    }
  });
}

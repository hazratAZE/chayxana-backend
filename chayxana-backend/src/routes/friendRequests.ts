import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import { FriendRequestNotFoundError, notifyFriendRequest } from "../services/friendRequestNotifications.js";

export interface FriendRequestRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  notify?: (input: { requesterUid: string; recipientUid: string }) => Promise<void>;
}

export function registerFriendRequestRoutes(
  app: Application,
  dependencies: FriendRequestRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const notify = dependencies.notify ?? notifyFriendRequest;

  app.post("/api/friends/requests/notify", async (request: Request, response: Response): Promise<void> => {
    const match = /^Bearer\s+(.+)$/i.exec(request.get("authorization") ?? "");
    if (!match) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }
    let requesterUid: string;
    try {
      requesterUid = (await verify(match[1])).uid;
    } catch {
      response.status(401).json({ error: "Invalid authentication token" });
      return;
    }
    if (!requesterUid?.trim()) {
      response.status(401).json({ error: "Invalid authenticated user" });
      return;
    }

    const recipientUid = request.body?.recipientUid;
    if (
      typeof recipientUid !== "string" || !recipientUid.trim() || recipientUid.length > 128 ||
      recipientUid.includes("/") || recipientUid === requesterUid
    ) {
      response.status(400).json({ error: "Invalid recipientUid" });
      return;
    }

    try {
      await notify({ requesterUid, recipientUid });
      // Deliberately says nothing about the recipient's devices or settings.
      response.status(202).json({ accepted: true });
    } catch (error) {
      if (error instanceof FriendRequestNotFoundError) {
        response.status(404).json({ error: "Friend request not found" });
        return;
      }
      console.error("Friend request push failed:", error);
      response.status(500).json({ error: "Could not send notification" });
    }
  });
}

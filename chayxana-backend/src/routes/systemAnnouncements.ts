import { randomUUID } from "node:crypto";
import type { Application, Request, Response } from "express";
import { verifyToken, type AuthUser } from "../services/firebase.js";
import { publishSystemAnnouncement, SystemAnnouncementPushError, type SystemAnnouncementPublishResult } from "../services/systemAnnouncements.js";
export interface SystemAnnouncementRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  adminUids?: string[];
  publish?: (input: { id: string; title: string; body: string }) => Promise<SystemAnnouncementPublishResult>;
}
function configuredAdminUids(value = process.env.SYSTEM_ANNOUNCEMENT_ADMIN_UIDS): string[] {
  return (value ?? "").split(",").map((uid) => uid.trim()).filter(Boolean);
}
export function registerSystemAnnouncementRoutes(app: Application, dependencies: SystemAnnouncementRouteDependencies = {}): void {
  const verify = dependencies.verify ?? verifyToken;
  const admins = dependencies.adminUids ?? configuredAdminUids();
  const publish = dependencies.publish ?? publishSystemAnnouncement;
  async function authenticatedUid(request: Request, response: Response): Promise<string | null> {
    const match = /^Bearer\s+(.+)$/i.exec(request.get("authorization") ?? "");
    if (!match) { response.status(401).json({ error: "Authentication required" }); return null; }
    try {
      const user = await verify(match[1]);
      if (!user.uid?.trim()) { response.status(401).json({ error: "Invalid authenticated user" }); return null; }
      return user.uid;
    } catch { response.status(401).json({ error: "Invalid authentication token" }); return null; }
  }
  app.post("/api/admin/announcements/system", async (request: Request, response: Response): Promise<void> => {
    const uid = await authenticatedUid(request, response);
    if (!uid) return;
    if (admins.length === 0) { response.status(503).json({ error: "System announcement publishing is not configured" }); return; }
    if (!admins.includes(uid)) { response.status(403).json({ error: "Administrator access required" }); return; }
    const title = typeof request.body?.title === "string" ? request.body.title.trim() : "";
    const body = typeof request.body?.body === "string" ? request.body.body.trim() : "";
    const requestedId = request.body?.announcementId;
    if (!title || title.length > 100 || !body || body.length > 2000) { response.status(400).json({ error: "Invalid announcement title or body" }); return; }
    if (requestedId !== undefined && (typeof requestedId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(requestedId))) { response.status(400).json({ error: "Invalid announcementId" }); return; }
    const id = requestedId ?? randomUUID();
    try {
      const result = await publish({ id, title, body });
      response.status(201).json({ published: true, pushSent: true, ...result });
    } catch (error) {
      if (error instanceof SystemAnnouncementPushError) {
        response.status(503).json({ published: true, pushSent: false, announcementId: error.announcementId, error: "Announcement saved, but push delivery failed" });
        return;
      }
      response.status(500).json({ error: "Could not publish system announcement" });
    }
  });
}

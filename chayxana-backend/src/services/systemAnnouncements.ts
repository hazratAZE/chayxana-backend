import { randomUUID } from "node:crypto";
import { getFirebaseApp } from "./firebase.js";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
export const SYSTEM_ANNOUNCEMENTS_TOPIC = "cayxana_all_users";
export interface SystemAnnouncementPublishResult { announcementId: string; pushMessageId: string; }
export class SystemAnnouncementPushError extends Error {
  constructor(readonly announcementId: string, options?: ErrorOptions) {
    super("Announcement was saved, but push delivery failed", options);
    this.name = "SystemAnnouncementPushError";
  }
}
export async function publishSystemAnnouncement(input: { id?: string; title: string; body: string }): Promise<SystemAnnouncementPublishResult> {
  const id = input.id ?? randomUUID();
  const app = getFirebaseApp();
  const ref = getFirestore(app).collection("systemAnnouncements").doc(id);
  await ref.create({ type: "system", title: input.title, body: input.body, createdAt: FieldValue.serverTimestamp() });
  try {
    const pushMessageId = await getMessaging(app).send({
      topic: SYSTEM_ANNOUNCEMENTS_TOPIC,
      notification: { title: input.title, body: input.body },
      data: { type: "system", announcementId: id },
    });
    return { announcementId: id, pushMessageId };
  } catch (error) {
    throw new SystemAnnouncementPushError(id, { cause: error });
  }
}

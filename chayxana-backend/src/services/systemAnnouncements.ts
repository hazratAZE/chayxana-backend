import { randomUUID } from "node:crypto";
import { getFirebaseApp } from "./firebase.js";
import { FieldPath, FieldValue, getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { selectTokenTargets, sendPush, type TokenTarget } from "./pushDelivery.js";

const TOKEN_PAGE_SIZE = 500;

export interface SystemAnnouncementPublishResult {
  announcementId: string;
  activeDeviceCount: number;
  successCount: number;
  failureCount: number;
  pushSent: boolean;
}

export class SystemAnnouncementPushError extends Error {
  constructor(readonly announcementId: string, options?: ErrorOptions) {
    super("Announcement was saved, but push delivery failed", options);
    this.name = "SystemAnnouncementPushError";
  }
}

async function loadTokenTargets(firestore: FirebaseFirestore.Firestore): Promise<TokenTarget[]> {
  const documents: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;

  while (true) {
    let query = firestore.collectionGroup("fcmDevices")
      .orderBy(FieldPath.documentId())
      .limit(TOKEN_PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    documents.push(...page.docs);
    if (page.size < TOKEN_PAGE_SIZE) break;
    cursor = page.docs[page.docs.length - 1];
  }

  return selectTokenTargets(documents, "systemNotifications");
}

export async function publishSystemAnnouncement(input: {
  id?: string;
  title: string;
  body: string;
}): Promise<SystemAnnouncementPublishResult> {
  const id = input.id ?? randomUUID();
  const app = getFirebaseApp();
  const firestore = getFirestore(app);
  const announcementRef = firestore.collection("systemAnnouncements").doc(id);
  await announcementRef.create({
    type: "system",
    title: input.title,
    body: input.body,
    createdAt: FieldValue.serverTimestamp(),
  });

  try {
    const targets = await loadTokenTargets(firestore);
    const { successCount, failureCount } = await sendPush(firestore, getMessaging(app), targets, {
      notification: { title: input.title, body: input.body },
      data: { type: "system", announcementId: id },
    });

    return {
      announcementId: id,
      activeDeviceCount: targets.length,
      successCount,
      failureCount,
      pushSent: successCount > 0,
    };
  } catch (error) {
    throw new SystemAnnouncementPushError(id, { cause: error });
  }
}

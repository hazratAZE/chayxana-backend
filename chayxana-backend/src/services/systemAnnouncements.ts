import { randomUUID } from "node:crypto";
import { getFirebaseApp } from "./firebase.js";
import { FieldPath, FieldValue, getFirestore, type DocumentReference } from "firebase-admin/firestore";
import { getMessaging, type MulticastMessage } from "firebase-admin/messaging";

const TOKEN_PAGE_SIZE = 500;
const MULTICAST_LIMIT = 500;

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

interface TokenTarget {
  token: string;
  refs: DocumentReference[];
}

async function loadTokenTargets(firestore: FirebaseFirestore.Firestore): Promise<TokenTarget[]> {
  const byToken = new Map<string, DocumentReference[]>();
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;

  while (true) {
    let query = firestore.collectionGroup("fcmDevices")
      .orderBy(FieldPath.documentId())
      .limit(TOKEN_PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    for (const document of page.docs) {
      const token = document.get("fcm_token");
      if (typeof token !== "string" || token.length === 0) continue;
      const refs = byToken.get(token) ?? [];
      refs.push(document.ref);
      byToken.set(token, refs);
    }
    if (page.size < TOKEN_PAGE_SIZE) break;
    cursor = page.docs[page.docs.length - 1];
  }

  return [...byToken].map(([token, refs]) => ({ token, refs }));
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
    let successCount = 0;
    let failureCount = 0;
    const messaging = getMessaging(app);

    for (let index = 0; index < targets.length; index += MULTICAST_LIMIT) {
      const batch = targets.slice(index, index + MULTICAST_LIMIT);
      const message: MulticastMessage = {
        tokens: batch.map((target) => target.token),
        notification: { title: input.title, body: input.body },
        data: { type: "system", announcementId: id },
      };
      const response = await messaging.sendEachForMulticast(message);
      successCount += response.successCount;
      failureCount += response.failureCount;

      const staleRefs: DocumentReference[] = [];
      response.responses.forEach((result, responseIndex) => {
        if (result.success || result.error?.code !== "messaging/registration-token-not-registered") return;
        staleRefs.push(...batch[responseIndex].refs);
      });
      for (let offset = 0; offset < staleRefs.length; offset += 500) {
        const writeBatch = firestore.batch();
        staleRefs.slice(offset, offset + 500).forEach((ref) => writeBatch.delete(ref));
        await writeBatch.commit();
      }
    }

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

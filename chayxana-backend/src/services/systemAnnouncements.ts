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

type DeviceSnapshot = Pick<FirebaseFirestore.QueryDocumentSnapshot, "ref" | "get">;

/**
 * Groups device registrations by token, dropping devices that switched system
 * notifications off. A missing preference (older app versions) means enabled.
 * When a token has several registrations, the most recently updated one decides.
 */
export function selectSystemTokenTargets(documents: DeviceSnapshot[]): TokenTarget[] {
  const byToken = new Map<string, { refs: DocumentReference[]; updatedAt: number; enabled: boolean }>();
  for (const document of documents) {
    const token = document.get("fcm_token");
    if (typeof token !== "string" || token.length === 0) continue;
    const updatedAt: number = document.get("updatedAt")?.toMillis?.() ?? 0;
    const enabled = document.get("systemNotifications") !== false;
    const entry = byToken.get(token);
    if (!entry) {
      byToken.set(token, { refs: [document.ref], updatedAt, enabled });
      continue;
    }
    entry.refs.push(document.ref);
    if (updatedAt > entry.updatedAt) {
      entry.updatedAt = updatedAt;
      entry.enabled = enabled;
    }
  }
  return [...byToken]
    .filter(([, entry]) => entry.enabled)
    .map(([token, { refs }]) => ({ token, refs }));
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

  return selectSystemTokenTargets(documents);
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

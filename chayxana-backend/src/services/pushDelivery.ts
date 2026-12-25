import type { DocumentReference } from "firebase-admin/firestore";
import type { Messaging, MulticastMessage } from "firebase-admin/messaging";

const MULTICAST_LIMIT = 500;
const MAX_NAME_LENGTH = 50;
const UNREGISTERED_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/installation-id-not-registered",
]);

/**
 * The app's `fcm_token` field holds a Firebase Installation ID (22 base64url
 * characters); registration tokens are much longer and contain a colon.
 */
const isInstallationId = (value: string) => /^[A-Za-z0-9_-]{22}$/.test(value);

/** Switches on the app's settings page. Chat messages have none on purpose. */
export type PushPreference = "systemNotifications" | "friendInvites";

export interface TokenTarget {
  token: string;
  refs: DocumentReference[];
}

export type PushMessaging = Pick<Messaging, "sendEachForMulticast">;

type DeviceSnapshot = Pick<FirebaseFirestore.QueryDocumentSnapshot, "ref" | "get">;

/**
 * Groups device registrations by token, dropping devices that switched the
 * given preference off. A missing preference (older app versions) means enabled,
 * and without a preference argument every device is included.
 * When a token has several registrations, the most recently updated one decides.
 */
export function selectTokenTargets(documents: DeviceSnapshot[], preference?: PushPreference): TokenTarget[] {
  const byToken = new Map<string, { refs: DocumentReference[]; updatedAt: number; enabled: boolean }>();
  for (const document of documents) {
    const token = document.get("fcm_token");
    if (typeof token !== "string" || token.length === 0) continue;
    const updatedAt: number = document.get("updatedAt")?.toMillis?.() ?? 0;
    const enabled = preference === undefined || document.get(preference) !== false;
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

/** Loads one user's push targets; see selectTokenTargets for the preference. */
export async function loadUserTokenTargets(
  firestore: FirebaseFirestore.Firestore,
  uid: string,
  preference?: PushPreference,
): Promise<TokenTarget[]> {
  const devices = await firestore.collection("userPushTokens").doc(uid).collection("fcmDevices").get();
  return selectTokenTargets(devices.docs, preference);
}

/** The user's public name, shortened for use in a notification. */
export async function loadDisplayName(firestore: FirebaseFirestore.Firestore, uid: string): Promise<string> {
  const rawName = (await firestore.collection("userDirectory").doc(uid).get()).get("displayName");
  const name = typeof rawName === "string" ? [...rawName.trim()].slice(0, MAX_NAME_LENGTH).join("") : "";
  return name || "Oyunçu";
}

/** Sends one message to every target and deletes registrations FCM reports as gone. */
export async function sendPush(
  firestore: FirebaseFirestore.Firestore,
  messaging: PushMessaging,
  targets: TokenTarget[],
  message: Omit<MulticastMessage, "tokens" | "fids">,
): Promise<{ successCount: number; failureCount: number }> {
  let successCount = 0;
  let failureCount = 0;
  for (let index = 0; index < targets.length; index += MULTICAST_LIMIT) {
    const batch = targets.slice(index, index + MULTICAST_LIMIT);
    const tokenTargets = batch.filter((target) => !isInstallationId(target.token));
    const fidTargets = batch.filter((target) => isInstallationId(target.token));
    // Responses come back in this order: all tokens, then all installation IDs.
    const ordered = [...tokenTargets, ...fidTargets];
    const response = await messaging.sendEachForMulticast({
      ...message,
      tokens: tokenTargets.map((target) => target.token),
      fids: fidTargets.map((target) => target.token),
    });
    successCount += response.successCount;
    failureCount += response.failureCount;

    const staleRefs: DocumentReference[] = [];
    response.responses.forEach((result, responseIndex) => {
      if (result.success || !UNREGISTERED_CODES.has(result.error?.code ?? "")) return;
      staleRefs.push(...ordered[responseIndex].refs);
    });
    for (let offset = 0; offset < staleRefs.length; offset += 500) {
      const writeBatch = firestore.batch();
      staleRefs.slice(offset, offset + 500).forEach((ref) => writeBatch.delete(ref));
      await writeBatch.commit();
    }
  }
  return { successCount, failureCount };
}

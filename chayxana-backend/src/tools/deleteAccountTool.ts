import type { Auth, UserRecord } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { deleteAccount } from "../services/accountDeletion.js";
import { levelFromStats } from "../services/domino365Stats.js";

export interface DeleteAccountToolDependencies {
  firestore: Firestore;
  auth: Pick<Auth, "getUser" | "getUserByEmail" | "deleteUser">;
  print: (line: string) => void;
  /** Asks the person at the keyboard. */
  ask: (question: string) => Promise<string>;
}

export type DeleteAccountResult = "deleted" | "cancelled" | "not-found" | "ambiguous";

async function orNull(user: Promise<UserRecord>): Promise<UserRecord | null> {
  try {
    return await user;
  } catch (error) {
    const code = (error as { code?: string }).code;
    // Anything else, such as missing rights, must not look like "no account".
    if (code === "auth/user-not-found" || code === "auth/invalid-uid") return null;
    throw error;
  }
}

/** UIDs of everybody with this player name: names are not unique. */
async function findByName(name: string, firestore: Firestore): Promise<string[]> {
  const directory = firestore.collection("userDirectory");
  const found = await Promise.all([
    directory.where("displayNameLower", "==", name.toLowerCase()).limit(20).get(),
    directory.where("displayName", "==", name).limit(20).get(),
  ]);
  return [...new Set(found.flatMap((snapshot) => snapshot.docs.map((doc) => doc.id)))];
}

const signInName = (user: UserRecord | null) => {
  if (!user) return "yok (giriş hesabı silinmiş)";
  const providers = user.providerData.map(({ providerId }) => providerId);
  if (providers.length === 0) return "misafir";
  return providers.map((id) => id === "google.com" ? "Google" : id).join(", ");
};

async function describe(
  uid: string,
  { firestore, auth, print }: DeleteAccountToolDependencies,
): Promise<{ exists: boolean; name: string; isGuest: boolean }> {
  const [user, profile, wallet, stats, friendships] = await Promise.all([
    orNull(auth.getUser(uid)),
    firestore.collection("users").doc(uid).get(),
    firestore.collection("wallets").doc(uid).get(),
    firestore.collection("domino365Stats").doc(uid).get(),
    firestore.collection("friendships").where("memberUids", "array-contains", uid).get(),
  ]);
  const exists = user !== null || profile.exists || wallet.exists || stats.exists;
  const name = String(profile.get("displayName") ?? "").trim();
  if (!exists) return { exists, name, isGuest: false };

  print("");
  print(`  Oyuncu adı : ${name || "-"}`);
  print(`  UID        : ${uid}`);
  print(`  Giriş      : ${signInName(user)}`);
  print(`  E-posta    : ${user?.email ?? "-"}`);
  print(`  Kayıt      : ${user?.metadata.creationTime ?? "-"}`);
  print(`  Son giriş  : ${user?.metadata.lastSignInTime ?? "-"}`);
  print(`  Bakiye     : ${wallet.get("coins") ?? 0} Coin, ${wallet.get("diamonds") ?? 0} elmas`);
  print(`  Oyun       : ${stats.get("gamesPlayed") ?? 0} oyun, seviye ${levelFromStats(stats.data())}`);
  print(`  Arkadaş    : ${friendships.docs.filter((doc) => doc.get("status") === "accepted").length}`);
  print("");
  return { exists, name, isGuest: user !== null && user.providerData.length === 0 };
}

/**
 * Shows the account of an e-mail address, UID or player name and deletes it
 * after the name was typed once more. Never deletes without that answer.
 */
export async function runDeleteAccountTool(
  input: string,
  dependencies: DeleteAccountToolDependencies,
): Promise<DeleteAccountResult> {
  const { firestore, auth, print, ask } = dependencies;
  const wanted = input.trim();
  if (!wanted || wanted.includes("/")) {
    print("Geçersiz giriş.");
    return "not-found";
  }

  let uid: string;
  if (wanted.includes("@")) {
    const user = await orNull(auth.getUserByEmail(wanted));
    if (!user) {
      print(`Bu e-postayla hesap yok: ${wanted}`);
      return "not-found";
    }
    uid = user.uid;
  } else {
    const byName = await findByName(wanted, firestore);
    if (byName.length > 1) {
      print(`"${wanted}" adında ${byName.length} oyuncu var. Doğru olanın UID'siyle tekrar çalıştırın:`);
      for (const candidate of byName) await describe(candidate, dependencies);
      return "ambiguous";
    }
    uid = byName[0] ?? wanted;
  }

  const account = await describe(uid, dependencies);
  if (!account.exists) {
    print(`Hesap bulunamadı: ${wanted}`);
    return "not-found";
  }
  print(account.isGuest
    ? "DİKKAT: Misafir hesabının sahibi e-postayla doğrulanamaz. Talebin gerçekten bu oyuncudan geldiğinden emin değilseniz silmeyin."
    : "Talebin yukarıdaki e-posta adresinden geldiğini kontrol edin.");
  print("Silme kalıcıdır: profil, bakiye, istatistik, arkadaşlıklar ve sohbetler (karşı tarafta da) silinir.");

  const expected = account.name || uid;
  const answer = await ask(
    `Silmek için ${account.name ? "oyuncu adını" : "UID'yi"} aynen yazın (${expected}), vazgeçmek için Enter: `,
  );
  if (answer.trim() !== expected) {
    print("Vazgeçildi, hiçbir şey silinmedi.");
    return "cancelled";
  }
  await deleteAccount(uid, firestore, auth);
  print("Hesap silindi.");
  return "deleted";
}

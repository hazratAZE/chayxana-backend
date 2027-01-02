import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type CollectionReference, type Firestore } from "firebase-admin/firestore";
import { after, before, beforeEach, describe, it } from "mocha";
import { deleteAccount } from "../src/services/accountDeletion.js";
import { friendshipPairKey } from "../src/services/friendRequestNotifications.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isLocalEmulator = Boolean(emulatorHost && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost));
const emulatorDescribe = isLocalEmulator ? describe : describe.skip;

emulatorDescribe("account deletion (Firestore emulator)", () => {
  let app: App;
  let firestore: Firestore;
  let alice: string;
  let bob: string;
  let carol: string;
  let deletedUsers: string[];
  const auth = { deleteUser: async (uid: string) => { deletedUsers.push(uid); } };

  before(() => {
    app = initializeApp({ projectId: "demo-account-deletion" }, `account-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));

  /** Everything the game stores about [uid] alone. */
  const ownDocuments = (uid: string) => [
    `users/${uid}`,
    `userDirectory/${uid}`,
    `wallets/${uid}`,
    `wallets/${uid}/transactions/welcome`,
    `receivedGifts/${uid}`,
    `domino365Stats/${uid}`,
    `domino365Stats/${uid}/matches/game`,
    `domino365WeeklyStats/2026-12-21/players/${uid}`,
    `domino101Stats/${uid}`,
    `domino101Stats/${uid}/matches/game`,
    `domino101WeeklyStats/2026-12-28/players/${uid}`,
    `domino365WeeklyStats/2026-12-28/players/${uid}`,
    // These two have no document of their own, only some below.
    `userPushTokens/${uid}/fcmDevices/phone`,
    `gameInviteNotifications/${uid}/senders/somebody`,
  ];
  const sharedDocuments = (first: string, second: string) => {
    const pair = friendshipPairKey(first, second);
    return [
      `friendships/${pair}`,
      `chats/${pair}`,
      `chats/${pair}/messages/one`,
      `chats/${pair}/messages/two`,
      `friendRequestNotifications/${pair}`,
      `chatMessageNotifications/${pair}/senders/${first}`,
      `chatMessageNotifications/${pair}/senders/${second}`,
      `gameInvites/${first}/received/${second}`,
      `gameInvites/${second}/received/${first}`,
      `gameInviteNotifications/${first}/senders/${second}`,
      `gameInviteNotifications/${second}/senders/${first}`,
    ];
  };

  async function allPaths(): Promise<string[]> {
    const paths: string[] = [];
    const walk = async (collections: CollectionReference[]): Promise<void> => {
      for (const collection of collections) {
        for (const ref of await collection.listDocuments()) {
          if ((await ref.get()).exists) paths.push(ref.path);
          await walk(await ref.listCollections());
        }
      }
    };
    await walk(await firestore.listCollections());
    return paths.sort();
  }

  beforeEach(async () => {
    for (const collection of await firestore.listCollections()) {
      await firestore.recursiveDelete(collection);
    }
    deletedUsers = [];
    [alice, bob, carol] = ["alice", "bob", "carol"].map((name) => `${name}-${randomUUID()}`);
    const batch = firestore.batch();
    for (const path of [alice, bob, carol].flatMap(ownDocuments)) batch.set(firestore.doc(path), { a: 1 });
    for (const [first, second] of [[alice, bob], [carol, alice], [bob, carol]]) {
      for (const path of sharedDocuments(first, second)) {
        batch.set(firestore.doc(path), { memberUids: [first, second].sort(), status: "removed" });
      }
    }
    batch.set(firestore.doc("rewardedAdClaims/a"), { uid: alice });
    batch.set(firestore.doc("rewardedAdClaims/b"), { uid: bob });
    for (const [reporterUid, reportedUid] of [[alice, bob], [bob, alice], [bob, carol]]) {
      batch.set(firestore.doc(`playerReports/${reporterUid}_${reportedUid}`), { reporterUid, reportedUid });
      batch.set(firestore.doc(`blocks/${reporterUid}_${reportedUid}`), { blockerUid: reporterUid, blockedUid: reportedUid });
    }
    batch.set(firestore.doc("openStakes/a"), { uid: alice });
    batch.set(firestore.doc("openStakes/b"), { uid: bob });
    batch.set(firestore.doc("purchases/a"), { uid: alice, productId: "diamonds_20" });
    batch.set(firestore.doc("purchases/b"), { uid: bob, productId: "diamonds_20" });
    batch.set(firestore.doc("domino365GameResults/shared"), { participantUids: [alice, bob] });
    batch.set(firestore.doc("systemAnnouncements/news"), { title: "News" });
    await batch.commit();
  });

  const untouched = () => [
    ...ownDocuments(bob), ...ownDocuments(carol), ...sharedDocuments(bob, carol),
    `blocks/${bob}_${carol}`, `playerReports/${bob}_${carol}`, "rewardedAdClaims/b", "openStakes/b", "purchases/a", "purchases/b", "domino365GameResults/shared", "systemAnnouncements/news",
  ].sort();

  it("removes every trace of the player and nothing of anybody else", async () => {
    await deleteAccount(alice, firestore, auth);
    const left = await allPaths();
    assert.deepEqual(left, untouched());
    for (const path of left) {
      const data = JSON.stringify((await firestore.doc(path).get()).data());
      assert.ok(!path.includes(alice) && !data.includes(alice), path);
    }
    assert.deepEqual(
      (await firestore.doc("domino365GameResults/shared").get()).get("participantUids"), [bob],
    );
    assert.deepEqual(deletedUsers, [alice]);
  });

  it("can be repeated after a failure and finishes the work", async () => {
    const failing = { deleteUser: async () => { throw new Error("network"); } };
    await assert.rejects(deleteAccount(alice, firestore, failing), /network/);
    await deleteAccount(alice, firestore, auth);
    const gone = { deleteUser: async () => { throw Object.assign(new Error(), { code: "auth/user-not-found" }); } };
    await deleteAccount(alice, firestore, gone);
    assert.deepEqual(await allPaths(), untouched());
  });

  it("removes what another phone saves until the sign-in is gone", async () => {
    await deleteAccount(alice, firestore, {
      deleteUser: async () => { await firestore.doc(`users/${alice}`).set({ displayName: "Alice" }); },
    });
    assert.deepEqual(await allPaths(), untouched());
  });
});

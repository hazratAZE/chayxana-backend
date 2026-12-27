import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { after, before, beforeEach, describe, it } from "mocha";
import { runDeleteAccountTool } from "../src/tools/deleteAccountTool.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isLocalEmulator = Boolean(emulatorHost && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost));
const emulatorDescribe = isLocalEmulator ? describe : describe.skip;

emulatorDescribe("delete-account command (Firestore emulator)", () => {
  let app: App;
  let firestore: Firestore;
  let lines: string[];
  let questions: string[];
  let users: Map<string, any>;

  before(() => {
    app = initializeApp({ projectId: "demo-account-tool" }, `tool-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));

  const missing = () => Object.assign(new Error("missing"), { code: "auth/user-not-found" });
  const auth: any = {
    getUser: async (uid: string) => {
      if (!users.has(uid)) throw missing();
      return users.get(uid);
    },
    getUserByEmail: async (email: string) => {
      const user = [...users.values()].find((item) => item.email === email);
      if (!user) throw missing();
      return user;
    },
    deleteUser: async (uid: string) => { users.delete(uid); },
  };
  const run = (input: string, answer = "") => {
    lines = [];
    questions = [];
    return runDeleteAccountTool(input, {
      firestore,
      auth,
      print: (line) => lines.push(line),
      ask: async (question) => { questions.push(question); return answer; },
    });
  };
  const exists = async (uid: string) => (await firestore.doc(`users/${uid}`).get()).exists;

  async function player(uid: string, name: string, email?: string) {
    users.set(uid, {
      uid, email, metadata: {}, providerData: email ? [{ providerId: "google.com" }] : [],
    });
    const profile = { uid, displayName: name, displayNameLower: name.toLowerCase() };
    await firestore.doc(`users/${uid}`).set(profile);
    await firestore.doc(`userDirectory/${uid}`).set(profile);
    await firestore.doc(`wallets/${uid}`).set({ coins: 120, diamonds: 3 });
  }

  beforeEach(async () => {
    for (const collection of await firestore.listCollections()) {
      await firestore.recursiveDelete(collection);
    }
    users = new Map();
    await player("uid-aysel", "Aysel", "aysel@example.com");
    await player("uid-guest", "Player Ab12", undefined);
    await player("uid-murad-1", "Murad", "m1@example.com");
    await player("uid-murad-2", "MURAD", "m2@example.com");
  });

  it("shows the account and deletes it once the name is typed", async () => {
    assert.equal(await run("aysel@example.com", "Aysel"), "deleted");
    const shown = lines.join("\n");
    for (const part of ["Aysel", "uid-aysel", "Google", "aysel@example.com", "120 Coin"]) {
      assert.ok(shown.includes(part), part);
    }
    assert.equal(await exists("uid-aysel"), false);
    assert.equal(users.has("uid-aysel"), false);
    assert.equal(await exists("uid-guest"), true);
  });

  it("deletes nothing after any other answer", async () => {
    for (const answer of ["", "evet", "y", "aysel", "uid-aysel"]) {
      assert.equal(await run("aysel@example.com", answer), "cancelled");
    }
    assert.equal(await exists("uid-aysel"), true);
    assert.equal(users.size, 4);
  });

  it("never chooses between players of the same name", async () => {
    assert.equal(await run("murad", "Murad"), "ambiguous");
    assert.deepEqual(questions, []);
    assert.ok(lines.join("\n").includes("uid-murad-1") && lines.join("\n").includes("uid-murad-2"));
    assert.equal(await run("uid-murad-2", "MURAD"), "deleted");
    assert.equal(await exists("uid-murad-1"), true);
  });

  it("warns about guests, whose owner cannot be checked", async () => {
    assert.equal(await run("Player Ab12"), "cancelled");
    assert.match(lines.join("\n"), /DİKKAT: Misafir/);
  });

  it("finds nothing without asking, but reports real errors", async () => {
    for (const input of ["nobody@example.com", "nobody", "", "a/b"]) {
      assert.equal(await run(input, input), "not-found");
      assert.deepEqual(questions, []);
    }
    const denied = { ...auth, getUserByEmail: async () => { throw Object.assign(new Error("denied"), { code: "auth/insufficient-permission" }); } };
    await assert.rejects(
      runDeleteAccountTool("aysel@example.com", {
        firestore, auth: denied, print: () => {}, ask: async () => "Aysel",
      }),
      /denied/,
    );
  });

  it("finishes a deletion that lost only the sign-in", async () => {
    users.delete("uid-aysel");
    assert.equal(await run("uid-aysel", "Aysel"), "deleted");
    assert.equal(await exists("uid-aysel"), false);
  });
});

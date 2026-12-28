import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { after, before, describe, it } from "mocha";
import { NotAtTableError, reportPlayer, type ReportReason } from "../src/services/playerReports.js";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isLocalEmulator = Boolean(emulatorHost && /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulatorHost));
const emulatorDescribe = isLocalEmulator ? describe : describe.skip;

emulatorDescribe("player reports (Firestore emulator)", () => {
  let app: App;
  let firestore: Firestore;
  before(() => {
    app = initializeApp({ projectId: "demo-gifts" }, `reports-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));

  it("keeps one report per game and only about players at the table", async () => {
    const [reporterUid, reportedUid] = [randomUUID(), randomUUID()];
    await firestore.doc(`userDirectory/${reportedUid}`).set({ displayName: "Bob" });
    const saved = async () =>
      (await firestore.collection("playerReports").where("reportedUid", "==", reportedUid).get()).docs;
    const report = (reason: ReportReason, seated = true) => reportPlayer(
      { reporterUid, reportedUid, roomId: "room1", reason },
      { firestore, table: { seatsBoth: async () => seated } },
    );
    await assert.rejects(report("insult", false), NotAtTableError);
    assert.equal((await saved()).length, 0);
    await report("insult");
    await report("cheating");
    const [only, ...others] = await saved();
    assert.equal(others.length, 0);
    assert.equal(only.get("reason"), "cheating");
    assert.equal(only.get("reporterUid"), reporterUid);
    assert.equal(only.get("reportedName"), "Bob");
  });
});

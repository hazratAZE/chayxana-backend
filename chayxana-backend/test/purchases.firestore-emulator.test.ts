import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { after, before, beforeEach, describe, it } from "mocha";
import type { PlayPurchase, PlayStore } from "../src/services/googlePlay.js";
import {
  DIAMOND_PACKS, playAccountId, PurchaseError, redeemPurchase, revokeRefundedPurchases,
} from "../src/services/purchases.js";

const isLocalEmulator = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? "");

(isLocalEmulator ? describe : describe.skip)("purchases (Firestore emulator)", () => {
  let app: App;
  let firestore: Firestore;
  let alice: string;
  let token: string;
  let sold: Map<string, PlayPurchase & { productId: string }>;
  let voided: string[];
  let consumed: string[];
  let consumeFails: boolean;
  const store: PlayStore = {
    async getPurchase(productId, purchaseToken) {
      const purchase = sold.get(purchaseToken);
      return purchase?.productId === productId ? { ...purchase } : null;
    },
    async consume(_, purchaseToken) {
      if (consumeFails) throw new Error("Google Play consumption failed with status 500");
      consumed.push(purchaseToken);
      sold.get(purchaseToken)!.consumptionState = 1;
    },
    listVoided: async () => voided.map((purchaseToken) => ({ purchaseToken })),
  };

  before(() => {
    app = initializeApp({ projectId: "demo-purchases" }, `purchases-${randomUUID()}`);
    firestore = getFirestore(app);
  });
  after(() => deleteApp(app));
  beforeEach(() => {
    alice = `alice-${randomUUID()}`;
    token = randomUUID();
    sold = new Map();
    voided = [];
    consumed = [];
    consumeFails = false;
  });

  const sell = (uid = alice, more: Partial<PlayPurchase> = {}, productId = "diamonds_50") =>
    sold.set(token, {
      productId, orderId: "GPA.1", purchaseState: 0, consumptionState: 0,
      obfuscatedExternalAccountId: playAccountId(uid), ...more,
    });
  const redeem = (uid = alice, productId = "diamonds_50") =>
    redeemPurchase({ uid, productId, purchaseToken: token }, { firestore, store });
  const balance = async (uid = alice) => {
    const wallet = await firestore.doc(`wallets/${uid}`).get();
    return [wallet.get("coins"), wallet.get("diamonds")];
  };
  const history = async (uid = alice) =>
    (await firestore.collection(`wallets/${uid}/transactions`).get()).docs
      .filter((entry) => entry.get("reason") !== "welcome_bonus")
      .map((entry) => [entry.get("type"), entry.get("currency"), entry.get("amount"), entry.get("reason")]).sort();
  const refused = (reason: string) => (error: unknown) =>
    error instanceof PurchaseError && error.reason === reason;

  it("credits a paid pack once, even when it is sent several times at once", async () => {
    sell();
    const results = await Promise.all([redeem(), redeem(), redeem()]);
    assert.deepEqual(results.map((result) => result.status).sort(),
      ["already_granted", "already_granted", "granted"]);
    assert.equal((await redeem()).status, "already_granted");
    // 250 is the welcome bonus.
    assert.deepEqual(await balance(), [5_250, 50]);
    assert.deepEqual(await history(), [
      ["credit", "coins", 5_000, "purchase"], ["credit", "diamonds", 50, "purchase"],
    ]);
  });

  it("gives nothing for unpaid, cancelled, unknown or other purchases", async () => {
    await assert.rejects(redeem(), refused("invalid"));
    sell(alice, { purchaseState: 2 });
    assert.deepEqual(await redeem(), { status: "pending" });
    sell(alice, { purchaseState: 1 });
    await assert.rejects(redeem(), refused("invalid"));
    sell(alice, { consumptionState: 1 });
    await assert.rejects(redeem(), refused("invalid"));
    sell(alice, { quantity: 2 });
    await assert.rejects(redeem(), refused("invalid"));
    // A cheap order cannot be passed off as an expensive one.
    sell(alice, {}, "diamonds_20");
    await assert.rejects(redeem(alice, "diamonds_1500"), refused("invalid"));
    assert.equal((await history()).length, 0);
    assert.deepEqual(consumed, []);
  });

  it("does not let another account take the pack", async () => {
    sell();
    await assert.rejects(redeem("mallory"), refused("other_account"));
    // An order without an account belongs to whoever sends it first.
    sell(alice, { obfuscatedExternalAccountId: undefined });
    await redeem();
    await assert.rejects(redeem("mallory"), refused("other_account"));
    assert.deepEqual(await balance(), [5_250, 50]);
  });

  it("repeats only the last step when Google could not be told", async () => {
    sell();
    consumeFails = true;
    await assert.rejects(redeem(), /consumption failed/);
    assert.deepEqual(await balance(), [5_250, 50]);
    consumeFails = false;
    assert.equal((await redeem()).status, "already_granted");
    assert.deepEqual(consumed, [token]);
    assert.deepEqual(await balance(), [5_250, 50]);
  });

  it("takes a refunded pack back once, but never below zero", async () => {
    sell();
    await redeem();
    await firestore.doc(`wallets/${alice}`).update({ coins: 900, diamonds: 60 });
    voided = [token, "sold-by-somebody-else"];
    assert.equal(await revokeRefundedPurchases(firestore, store), 1);
    assert.equal(await revokeRefundedPurchases(firestore, store), 0);
    assert.deepEqual(await balance(), [0, 10]);
    assert.deepEqual((await history()).filter(([type]) => type === "debit"), [
      ["debit", "coins", 900, "purchase_refund"], ["debit", "diamonds", 50, "purchase_refund"],
    ]);
    // The old order cannot be used again.
    assert.equal((await redeem()).status, "already_granted");
    assert.deepEqual(await balance(), [0, 10]);
  });

  it("marks the refund of a deleted account", async () => {
    sell();
    await redeem();
    const record = (await firestore.collection("purchases").where("uid", "==", alice).get()).docs[0];
    await record.ref.set({ ...record.data(), uid: null });
    voided = [token];
    assert.equal(await revokeRefundedPurchases(firestore, store), 1);
    assert.deepEqual(await balance(), [5_250, 50]);
    await assert.rejects(redeem(), refused("other_account"));
  });

  it("sells the packs the app shows", () => {
    for (const [id, pack] of Object.entries(DIAMOND_PACKS)) {
      assert.equal(id, `diamonds_${pack.diamonds}`);
      assert.equal(pack.coins, pack.diamonds * 100);
    }
  });
});

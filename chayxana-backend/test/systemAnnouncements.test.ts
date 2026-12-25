import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import type { Server } from "node:http";
import { afterEach, describe, it } from "mocha";
import { registerSystemAnnouncementRoutes } from "../src/routes/systemAnnouncements.js";
import { selectSystemTokenTargets } from "../src/services/systemAnnouncements.js";

describe("system announcement recipients", () => {
  function device(id: string, data: Record<string, unknown>) {
    return { ref: { id }, get: (field: string) => data[field] } as unknown as
      Parameters<typeof selectSystemTokenTargets>[0][number];
  }
  const at = (millis: number) => ({ toMillis: () => millis });
  const tokens = (documents: ReturnType<typeof device>[]) =>
    selectSystemTokenTargets(documents).map((target) => target.token);

  it("skips only devices that switched system notifications off", () => {
    assert.deepEqual(tokens([
      device("on", { fcm_token: "on", systemNotifications: true }),
      device("off", { fcm_token: "off", systemNotifications: false }),
      device("legacy", { fcm_token: "legacy" }),
      device("invites-off", { fcm_token: "invites-off", friendInvites: false }),
      device("empty", { fcm_token: "" }),
    ]), ["on", "legacy", "invites-off"]);
  });

  it("uses the newest registration when a token is stored more than once", () => {
    const older = device("older", { fcm_token: "t", systemNotifications: true, updatedAt: at(1) });
    const newer = device("newer", { fcm_token: "t", systemNotifications: false, updatedAt: at(2) });
    assert.deepEqual(tokens([older, newer]), []);
    assert.deepEqual(tokens([newer, older]), []);
  });
});

describe("system announcement API", () => {
  let server: Server | undefined;
  let published: Array<{ id: string | undefined; title: string; body: string }>;
  afterEach(async () => {
    if (!server) return;
    const closing = once(server, "close");
    server.close();
    await closing;
    server = undefined;
  });

  async function start(options: {
    adminUids?: string[];
    verify?: (token: string | undefined) => Promise<{ uid: string }>;
    publish?: (input: { id: string | undefined; title: string; body: string }) => Promise<{
      announcementId: string; activeDeviceCount: number; successCount: number; failureCount: number; pushSent: boolean;
    }>;
  } = {}) {
    published = [];
    const app = express();
    app.use(express.json());
    registerSystemAnnouncementRoutes(app, {
      adminUids: options.adminUids ?? ["admin-uid"],
      verify: options.verify ?? (async (token) => { if (token !== "valid") throw new Error("invalid"); return { uid: "admin-uid" }; }),
      publish: options.publish ?? (async (input) => {
        published.push(input);
        return { announcementId: input.id ?? "generated-id", activeDeviceCount: 3, successCount: 3, failureCount: 0, pushSent: true };
      }),
    });
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    return "http://127.0.0.1:" + address.port + "/api/admin/announcements/system";
  }

  it("requires a verified admin and returns DB-token fanout counts", async () => {
    const url = await start();
    const response = await fetch(url, {
      method: "POST", headers: { authorization: "Bearer valid", "content-type": "application/json" },
      body: JSON.stringify({ announcementId: "release_2026", title: "New version", body: "Version 1.1 is available." }),
    });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), {
      published: true, announcementId: "release_2026", activeDeviceCount: 3,
      successCount: 3, failureCount: 0, pushSent: true,
    });
    assert.deepEqual(published, [{ id: "release_2026", title: "New version", body: "Version 1.1 is available." }]);
  });

  it("reports a published announcement when no device token is registered", async () => {
    const url = await start({ publish: async (input) => ({
      announcementId: input.id ?? "generated-id", activeDeviceCount: 0,
      successCount: 0, failureCount: 0, pushSent: false,
    }) });
    const response = await fetch(url, {
      method: "POST", headers: { authorization: "Bearer valid", "content-type": "application/json" },
      body: JSON.stringify({ title: "Title", body: "Body" }),
    });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), {
      published: true, announcementId: "generated-id", activeDeviceCount: 0,
      successCount: 0, failureCount: 0, pushSent: false,
    });
  });

  it("rejects non-admin users and invalid tokens", async () => {
    let url = await start({ verify: async () => ({ uid: "player" }) });
    let response = await fetch(url, {
      method: "POST", headers: { authorization: "Bearer valid", "content-type": "application/json" },
      body: JSON.stringify({ title: "Title", body: "Body" }),
    });
    assert.equal(response.status, 403);
    const closing = once(server!, "close");
    server!.close();
    await closing;
    server = undefined;
    url = await start();
    response = await fetch(url, {
      method: "POST", headers: { authorization: "Bearer invalid", "content-type": "application/json" },
      body: JSON.stringify({ title: "Title", body: "Body" }),
    });
    assert.equal(response.status, 401);
  });

  it("rejects missing announcement fields", async () => {
    const url = await start();
    const response = await fetch(url, {
      method: "POST", headers: { authorization: "Bearer valid", "content-type": "application/json" },
      body: JSON.stringify({ title: " ", body: "Body" }),
    });
    assert.equal(response.status, 400);
  });
});

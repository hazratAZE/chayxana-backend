import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import type { Server } from "node:http";
import { afterEach, describe, it } from "mocha";
import { registerAppContentRoutes } from "../src/routes/appContent.js";

describe("public app content", () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (!server) return;
    const closing = once(server, "close");
    server.close();
    await closing;
    server = undefined;
  });

  it("serves the privacy and help text as separate content", async () => {
    const app = express();
    registerAppContentRoutes(app);
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");

    const privacyResponse = await fetch(
      `http://127.0.0.1:${address.port}/api/app-content/privacy-policy`,
    );
    const helpResponse = await fetch(
      `http://127.0.0.1:${address.port}/api/app-content/help-support`,
    );
    const privacy = await privacyResponse.json() as { title: string; body: string };
    const help = await helpResponse.json() as { title: string; body: string };

    assert.equal(privacyResponse.status, 200);
    assert.equal(privacy.title, "Məxfilik siyasəti");
    assert.match(privacy.body, /Firebase Authentication/);
    assert.equal(helpResponse.status, 200);
    assert.equal(help.title, "Kömək və dəstək");
    assert.match(help.body, /Problem davam edirsə/);
  });
});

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
    const termsResponse = await fetch(
      `http://127.0.0.1:${address.port}/api/app-content/terms-and-privacy`,
    );
    const terms = await termsResponse.json() as { title: string; body: string };
    assert.equal(termsResponse.status, 200);
    assert.equal(terms.title, "Qaydalar və məxfilik");
    for (const topic of [/real pul dəyəri yoxdur/, /Botlar/, /Google Mobile Ads/, /silinməsi/]) {
      assert.match(terms.body, topic);
    }
    assert.equal(helpResponse.status, 200);
    assert.equal(help.title, "Kömək və dəstək");
    assert.match(help.body, /Problem davam edirsə/);
    assert.match(help.body, /yerinə bot oynaya bilər/);
  });
});

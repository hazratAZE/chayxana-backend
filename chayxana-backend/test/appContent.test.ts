import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import type { Server } from "node:http";
import { afterEach, describe, it } from "mocha";
import { APP_CONTENT } from "../src/content/appContent.js";
import { DOMINO_GAME_TITLES } from "../src/rooms/Domino365RoomListing.js";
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

  it("serves the language of the player, or English while it is missing", async () => {
    const app = express();
    registerAppContentRoutes(app);
    server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const title = async (query: string) => {
      const response = await fetch(
        `http://127.0.0.1:${address.port}/api/app-content/help-support${query}`,
      );
      return (await response.json() as { title: string }).title;
    };
    for (const [query, expected] of [
      ["", "Kömək və dəstək"],
      ["?lang=", "Kömək və dəstək"],
      ["?lang=az", "Kömək və dəstək"],
      ["?lang=en", "Help and support"],
      ["?lang=tr", "Yardım ve destek"],
      ["?lang=TR-tr", "Yardım ve destek"],
      ["?lang=de", "Help and support"],
      ["?lang=constructor", "Help and support"],
      ["?lang=en&lang=tr", "Kömək və dəstək"],
    ]) {
      assert.equal(await title(query), expected, query);
    }
  });

  it("tells in every language what gifts, reports and blocks store", () => {
    const topics: Record<string, RegExp[]> = {
      az: [/hədiyyə/i, /şikayət/i, /blok/i],
      en: [/gift/i, /report/i, /block/i],
      tr: [/hediye/i, /şikâyet/i, /engelle/i],
    };
    assert.deepEqual(Object.keys(topics).sort(), Object.keys(APP_CONTENT).sort());
    for (const [language, content] of Object.entries(APP_CONTENT)) {
      for (const text of [content.privacyPolicy, content.termsAndPrivacy]) {
        for (const topic of topics[language]) assert.match(text.body, topic, language);
      }
    }
  });

  it("names every game whose statistics are stored", () => {
    for (const [language, content] of Object.entries(APP_CONTENT)) {
      for (const text of [content.privacyPolicy, content.termsAndPrivacy]) {
        for (const title of Object.values(DOMINO_GAME_TITLES)) {
          assert.ok(text.body.includes(title), `${language}: ${title}`);
        }
      }
    }
  });

  it("says the same in every language: equal sections and points", () => {
    const outline = (text: string) =>
      text.split("\n").map((line) =>
        /^\d+\. /.test(line) ? line.split(".")[0] : line.startsWith("• ") ? "•" : line === "" ? "" : "text");
    for (const [language, content] of Object.entries(APP_CONTENT)) {
      for (const key of ["privacyPolicy", "termsAndPrivacy", "helpSupport"] as const) {
        assert.ok(content[key].title.length > 0);
        assert.deepEqual(
          outline(content[key].body), outline(APP_CONTENT.az[key].body), `${language} ${key}`,
        );
      }
    }
  });
});

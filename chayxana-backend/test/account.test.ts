import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import type { Server } from "node:http";
import { afterEach, beforeEach, describe, it } from "mocha";
import { registerAccountRoutes } from "../src/routes/account.js";
import { APP_CONTENT } from "../src/content/appContent.js";
import { MINIMUM_AGE, SUPPORT_EMAIL } from "../src/content/publisher.js";
import { deleteAccount } from "../src/services/accountDeletion.js";

describe("DELETE /api/account", () => {
  let server: Server;
  let url: string;
  let page: string;
  let removed: string[];
  let failure: Error | undefined;

  beforeEach(async () => {
    removed = [];
    failure = undefined;
    const app = express();
    app.use(express.json());
    registerAccountRoutes(app, {
      verify: async (token) => {
        if (token !== "alice-token") throw new Error("Invalid");
        return { uid: "alice" };
      },
      remove: async (uid) => {
        if (failure) throw failure;
        removed.push(uid);
      },
    });
    server = app.listen(0);
    await once(server, "listening");
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/account`;
    page = url.replace("/api/account", "/account-deletion");
  });
  afterEach(async () => {
    const closing = once(server, "close");
    server.close();
    await closing;
  });

  it("deletes only the account of the token", async () => {
    const response = await fetch(`${url}?uid=bob`, {
      method: "DELETE",
      headers: { Authorization: "Bearer alice-token", "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "bob" }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(removed, ["alice"]);
  });

  it("deletes nothing without a valid token", async () => {
    for (const headers of [{}, { Authorization: "Bearer wrong" }, { Authorization: "alice-token" }]) {
      assert.equal((await fetch(url, { method: "DELETE", headers: headers as any })).status, 401);
    }
    assert.deepEqual(removed, []);
  });

  it("reports a failure without its details", async () => {
    failure = new Error("secret path");
    const response = await fetch(url, {
      method: "DELETE",
      headers: { Authorization: "Bearer alice-token" },
    });
    assert.equal(response.status, 500);
    assert.ok(!(await response.text()).includes("secret"));
  });

  describe("public page", () => {
    const previous = process.env.SUPPORT_EMAIL;
    afterEach(() => {
      if (previous === undefined) delete process.env.SUPPORT_EMAIL;
      else process.env.SUPPORT_EMAIL = previous;
    });
    const open = async (query = "", accept = "*") => {
      const response = await fetch(page + query, { headers: { "Accept-Language": accept } });
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type") ?? "", /text\/html; charset=utf-8/);
      return response.text();
    };
    const language = (html: string) => /<html lang="(\w+)">/.exec(html)?.[1];

    it("opens without a sign-in in the chosen language or that of the browser", async () => {
      for (const [query, accept, expected] of [
        ["?lang=az", "tr", "az"],
        ["?lang=en", "tr", "en"],
        ["", "tr-TR,tr;q=0.9,en;q=0.5", "tr"],
        ["", "az", "az"],
        ["", "de-DE", "en"],
        ["", "*", "en"],
        ["?lang=de", "az", "az"],
        ["?lang=<script>", "fr", "en"],
      ]) {
        const html = await open(query, accept);
        assert.equal(language(html), expected, `${query} ${accept}`);
        assert.ok(!html.includes("<script"));
      }
      assert.deepEqual(removed, []);
    });

    it("names the support address, and never a damaged one", async () => {
      delete process.env.SUPPORT_EMAIL;
      for (const lang of ["az", "en", "tr"]) {
        const html = await open(`?lang=${lang}`);
        assert.ok(html.includes(`href="mailto:${SUPPORT_EMAIL}"`) && !html.includes("{email}"));
      }
      process.env.SUPPORT_EMAIL = "support@example.com";
      for (const lang of ["az", "en", "tr"]) {
        const html = await open(`?lang=${lang}`);
        assert.ok(html.includes('href="mailto:support@example.com"'));
        assert.ok(!html.includes("{email}"));
      }
      process.env.SUPPORT_EMAIL = 'x@y"><b>';
      assert.ok(!(await open()).includes("<b>"));
    });

    it("shows the privacy texts of the app as a page for the stores", async () => {
      const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code));
      for (const [code, content] of Object.entries(APP_CONTENT)) {
        const response = await fetch(`${page.replace("/account-deletion", "/privacy")}?lang=${code}`);
        assert.equal(response.status, 200);
        const html = await response.text();
        assert.equal(language(html), code);
        assert.ok(html.includes(`href="mailto:${SUPPORT_EMAIL}"`));
        assert.ok(html.includes(`href="/account-deletion?lang=${code}"`));
        assert.equal((html.match(/<h2>/g) ?? []).length, 12);
        const shown = text(html);
        for (const { body } of [content.privacyPolicy, content.termsAndPrivacy]) {
          assert.ok(body.includes(`${MINIMUM_AGE}`), code);
          for (const line of body.split("\n")) assert.ok(shown.includes(line.replace(/^• /, "")), line);
        }
      }
      // English for everybody else.
      const other = await fetch(page.replace("/account-deletion", "/privacy"), { headers: { "Accept-Language": "de" } });
      assert.equal(language(await other.text()), "en");
    });
  });

  it("refuses an ID that is no single document", async () => {
    for (const uid of ["", "a/b"]) {
      await assert.rejects(deleteAccount(uid, {} as any, {} as any));
    }
  });
});

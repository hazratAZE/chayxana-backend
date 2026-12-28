import type { Application, Request, Response } from "express";
import {
  ACCOUNT_DELETION_LANGUAGES,
  ACCOUNT_DELETION_PATH,
  accountDeletionPage,
} from "../content/accountDeletionPage.js";
import { PRIVACY_LANGUAGES, PRIVACY_PATH, privacyPage } from "../content/privacyPage.js";
import { SUPPORT_EMAIL } from "../content/publisher.js";
import { deleteAccount } from "../services/accountDeletion.js";
import { verifyToken, type AuthUser } from "../services/firebase.js";

export interface AccountRouteDependencies {
  verify?: (token: string | undefined) => Promise<AuthUser>;
  remove?: (uid: string) => Promise<void>;
}

/** `?lang=` wins over the language of the browser; English is the fallback. */
function sendPublicPage(
  request: Request, response: Response, languages: string[], render: (language: string) => string,
): void {
  const wanted = request.query.lang;
  const language = typeof wanted === "string" && languages.includes(wanted)
    ? wanted
    : request.acceptsLanguages(["en", ...languages]) || "en";
  response
    .set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
    .vary("Accept-Language")
    .type("html")
    .send(render(language));
}

export function registerAccountRoutes(
  app: Application,
  dependencies: AccountRouteDependencies = {},
): void {
  const verify = dependencies.verify ?? verifyToken;
  const remove = dependencies.remove ?? deleteAccount;

  // Public pages for the stores and for players without the app.
  app.get(PRIVACY_PATH, (request, response) => {
    sendPublicPage(request, response, PRIVACY_LANGUAGES, privacyPage);
  });
  app.get(ACCOUNT_DELETION_PATH, (request, response) => {
    sendPublicPage(request, response, ACCOUNT_DELETION_LANGUAGES, (language) =>
      accountDeletionPage(language, process.env.SUPPORT_EMAIL || SUPPORT_EMAIL));
  });

  /** Deletes the account of the token; no other one can be named. */
  app.delete("/api/account", async (request, response): Promise<void> => {
    const match = /^Bearer\s+(.+)$/i.exec(request.get("authorization") ?? "");
    let uid = "";
    try {
      if (match) uid = (await verify(match[1])).uid?.trim() ?? "";
    } catch {
      // Answered below like a missing token.
    }
    if (!uid) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }
    try {
      await remove(uid);
      response.status(200).json({ deleted: true });
    } catch (error) {
      console.error("Account deletion failed:", error);
      response.status(500).json({ error: "Account deletion failed" });
    }
  });
}

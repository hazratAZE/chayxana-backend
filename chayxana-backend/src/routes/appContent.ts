import type { Application, Request, Response } from "express";
import { appContentFor, type AppContent } from "../content/appContent.js";

function sendText(key: keyof AppContent) {
  return (request: Request, response: Response): void => {
    // The language is part of the address, so caches keep them apart.
    response.set("Cache-Control", "public, max-age=3600").status(200)
      .json(appContentFor(request.query.lang)[key]);
  };
}

/** `?lang=en` chooses the language. */
export function registerAppContentRoutes(app: Application): void {
  app.get("/api/app-content/privacy-policy", sendText("privacyPolicy"));
  app.get("/api/app-content/terms-and-privacy", sendText("termsAndPrivacy"));
  app.get("/api/app-content/help-support", sendText("helpSupport"));
}

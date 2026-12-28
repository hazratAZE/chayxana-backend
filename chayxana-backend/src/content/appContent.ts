import { az } from "./az.js";
import { en } from "./en.js";
import { tr } from "./tr.js";

export interface AppText {
  title: string;
  body: string;
}

/**
 * Longer texts shown in the app. Keep them true to what the game and server
 * really do: stakes and payouts (Domino365Room), rewards, bots, gifts, reports,
 * blocks, stored data.
 */
export interface AppContent {
  privacyPolicy: AppText;
  /** Shown on the login screen. */
  termsAndPrivacy: AppText;
  helpSupport: AppText;
}

export const APP_CONTENT: Readonly<Record<string, AppContent>> = { az, en, tr };

/**
 * The texts in the player's language, in English while it is not translated.
 * Apps from before the translations send no language and keep Azerbaijani.
 */
export function appContentFor(language: unknown): AppContent {
  if (typeof language !== "string" || language.trim() === "") return az;
  const code = language.trim().toLowerCase().split(/[-_]/)[0];
  return Object.hasOwn(APP_CONTENT, code) ? APP_CONTENT[code] : en;
}

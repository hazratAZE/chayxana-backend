import { ACCOUNT_DELETION_PATH } from "./accountDeletionPage.js";
import { APP_CONTENT } from "./appContent.js";
import { escapeHtml, publicPage } from "./publicPage.js";
import { SUPPORT_EMAIL, TEXTS_UPDATED } from "./publisher.js";

export const PRIVACY_PATH = "/privacy";
export const PRIVACY_LANGUAGES = Object.keys(APP_CONTENT);

const LABELS: Readonly<Record<string, { language: string; updated: string; deletion: string }>> = {
  az: { language: "Azərbaycanca", updated: "Son yenilənmə", deletion: "Hesabın silinməsi" },
  en: { language: "English", updated: "Last updated", deletion: "Deleting your account" },
  tr: { language: "Türkçe", updated: "Son güncelleme", deletion: "Hesabın silinmesi" },
};

/** The plain texts of the app: "• " starts a point and "1. " a section. */
function textToHtml(text: string): string {
  const html: string[] = [];
  let points: string[] = [];
  const closeList = () => {
    if (points.length > 0) html.push(`<ul>${points.join("")}</ul>`);
    points = [];
  };
  for (const line of text.split("\n")) {
    const content = escapeHtml(line.trim()).replaceAll(
      SUPPORT_EMAIL, `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`,
    );
    if (line.startsWith("• ")) {
      points.push(`<li>${content.slice(2)}</li>`);
      continue;
    }
    closeList();
    if (content) html.push(/^\d+\. /.test(content) ? `<h2>${content}</h2>` : `<p>${content}</p>`);
  }
  closeList();
  return html.join("\n");
}

/**
 * What the app shows under privacy and at the sign-in, as one page for the
 * stores. [language] is one of PRIVACY_LANGUAGES.
 */
export function privacyPage(language: string): string {
  const { privacyPolicy, termsAndPrivacy } = APP_CONTENT[language];
  const labels = LABELS[language];
  return publicPage({
    path: PRIVACY_PATH,
    language,
    languages: PRIVACY_LANGUAGES.map((code) => [code, LABELS[code].language]),
    title: `Çayxana — ${privacyPolicy.title}`,
    body: `<p class="note">${labels.updated}: ${TEXTS_UPDATED.split("-").reverse().join(".")}</p>
${textToHtml(privacyPolicy.body)}
<p><a href="${ACCOUNT_DELETION_PATH}?lang=${language}">${labels.deletion}</a></p>
<h1>${escapeHtml(termsAndPrivacy.title)}</h1>
${textToHtml(termsAndPrivacy.body)}`,
  });
}

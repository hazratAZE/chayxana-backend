interface PageText {
  /** Name of the language in the switch at the top. */
  language: string;
  title: string;
  intro: string;
  inAppTitle: string;
  steps: string[];
  requestTitle: string;
  /** `{email}` becomes the address. */
  requestByEmail: string;
  requestByStore: string;
  requestDetails: string;
  deletedTitle: string;
  deleted: string[];
  keptTitle: string;
  kept: string;
  final: string;
}

// Keep the lists true to src/services/accountDeletion.ts.
const PAGES: Readonly<Record<string, PageText>> = {
  az: {
    language: "Azərbaycanca",
    title: "Çayxana hesabının silinməsi",
    intro: "Çayxana oyunundakı hesabınızı və məlumatlarınızı istənilən vaxt silə bilərsiniz.",
    inAppTitle: "Tətbiqdə silmək",
    steps: [
      "Çayxana tətbiqini açın və hesabınıza daxil olun.",
      "Aşağıdakı menyudan Profil bölməsini açın.",
      "Səhifənin sonunda \"Hesabı sil\" düyməsinə toxunun.",
      "Xəbərdarlığı oxuyub təsdiqləyin. Hesab dərhal silinir.",
    ],
    requestTitle: "Tətbiq artıq telefonunuzda yoxdursa",
    requestByEmail: "Silinmə sorğusunu {email} ünvanına göndərin.",
    requestByStore: "Tətbiqin yayımlandığı mağazadakı developer səhifəsindən bizə yazın.",
    requestDetails: "Oyunçu adınızı yazın. Google ilə daxil olmusunuzsa, sorğunu həmin Google hesabının ünvanından göndərin ki, hesabın sizə aid olduğunu yoxlaya bilək. Şifrə və ya təsdiq kodu göndərməyin.",
    deletedTitle: "Həmişəlik silinən məlumatlar",
    deleted: [
      "Giriş hesabı, profil adı, avatar və səviyyə",
      "Coin, almaz və əməliyyat tarixçəsi",
      "Oyun statistikası və son oyunlar",
      "Dostluqlar, sorğular və oyun dəvətləri",
      "Söhbətlər və bütün mesajlar (qarşı tərəfdə də)",
      "Aldığınız hədiyyələr, bloklamalar və şikayət qeydləri",
      "Cihazın bildiriş identifikatoru",
    ],
    keptTitle: "Saxlanılan məlumatlar",
    kept: "Digər oyunçularla oynanmış oyunların hesabı qala bilər, amma sizin kimliyiniz ondan çıxarılır. Göndərdiyiniz hədiyyələr alanın profilində adınız olmadan qalır.",
    final: "Silinmiş hesabı bərpa etmək mümkün deyil.",
  },
  en: {
    language: "English",
    title: "Deleting your Çayxana account",
    intro: "You can delete your account and your data in the game Çayxana at any time.",
    inAppTitle: "Delete it in the app",
    steps: [
      "Open the Çayxana app and sign in to your account.",
      "Open Profile in the menu at the bottom.",
      "Tap \"Delete account\" at the end of the page.",
      "Read the warning and confirm. The account is deleted immediately.",
    ],
    requestTitle: "If you no longer have the app",
    requestByEmail: "Send your deletion request to {email}.",
    requestByStore: "Write to us through the developer page in the store where the app is published.",
    requestDetails: "Tell us your player name. If you signed in with Google, send the request from the address of that Google account, so that we can check that the account is yours. Do not send a password or verification code.",
    deletedTitle: "Data that is deleted permanently",
    deleted: [
      "Sign-in account, profile name, avatar and level",
      "Coins, diamonds and transaction history",
      "Game statistics and recent games",
      "Friendships, requests and game invitations",
      "Chats and all messages (for the other person as well)",
      "Received gifts, blocks and reports",
      "The notification identifier of your device",
    ],
    keptTitle: "Data that is kept",
    kept: "The score of games played with others may remain, but your identity is removed from it. Gifts you sent stay on the recipient's profile without your name.",
    final: "A deleted account cannot be recovered.",
  },
  tr: {
    language: "Türkçe",
    title: "Çayxana hesabının silinmesi",
    intro: "Çayxana oyunundaki hesabınızı ve verilerinizi istediğiniz zaman silebilirsiniz.",
    inAppTitle: "Uygulamadan silmek",
    steps: [
      "Çayxana uygulamasını açın ve hesabınıza giriş yapın.",
      "Alttaki menüden Profil bölümünü açın.",
      "Sayfanın sonundaki \"Hesabı sil\" düğmesine dokunun.",
      "Uyarıyı okuyup onaylayın. Hesap hemen silinir.",
    ],
    requestTitle: "Uygulama artık telefonunuzda yoksa",
    requestByEmail: "Silme talebinizi {email} adresine gönderin.",
    requestByStore: "Uygulamanın yayınlandığı mağazadaki geliştirici sayfasından bize yazın.",
    requestDetails: "Oyuncu adınızı yazın. Google ile giriş yaptıysanız hesabın size ait olduğunu doğrulayabilmemiz için talebi o Google hesabının adresinden gönderin. Şifre veya doğrulama kodu göndermeyin.",
    deletedTitle: "Kalıcı olarak silinen veriler",
    deleted: [
      "Giriş hesabı, profil adı, avatar ve seviye",
      "Coin, elmas ve işlem geçmişi",
      "Oyun istatistikleri ve son oyunlar",
      "Arkadaşlıklar, istekler ve oyun davetleri",
      "Sohbetler ve tüm mesajlar (karşı tarafta da)",
      "Aldığınız hediyeler, engellemeler ve şikâyet kayıtları",
      "Cihazın bildirim kimliği",
    ],
    keptTitle: "Saklanan veriler",
    kept: "Diğer oyuncularla oynanan oyunların skoru kalabilir, ancak kimliğiniz ondan çıkarılır. Gönderdiğiniz hediyeler alanın profilinde adınız olmadan kalır.",
    final: "Silinen hesabı geri getirmek mümkün değildir.",
  },
};

export const ACCOUNT_DELETION_LANGUAGES = Object.keys(PAGES);
export const ACCOUNT_DELETION_PATH = "/account-deletion";

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** [language] is one of ACCOUNT_DELETION_LANGUAGES. */
export function accountDeletionPage(language: string, supportEmail?: string): string {
  const page = PAGES[language];
  const email = supportEmail?.trim() ?? "";
  const list = (tag: string, items: string[]) =>
    `<${tag}>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</${tag}>`;
  const contact = /^[^\s@<>"']+@[^\s@<>"']+$/.test(email)
    ? escapeHtml(page.requestByEmail).replace(
      "{email}",
      `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>`,
    )
    : escapeHtml(page.requestByStore);
  const languages = Object.entries(PAGES).map(([code, { language: name }]) =>
    code === language
      ? `<strong>${name}</strong>`
      : `<a href="${ACCOUNT_DELETION_PATH}?lang=${code}" hreflang="${code}">${name}</a>`
  ).join(" ");

  return `<!DOCTYPE html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)}</title>
<style>
body{margin:0;padding:24px 16px 40px;background:#f7f1e1;color:#20332c;font:16px/1.55 system-ui,sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 22px;background:#fffcf2;border:3px solid #e3ae45;border-radius:22px}
nav{max-width:640px;margin:0 auto 16px}
nav a,nav strong{display:inline-block;padding:8px 10px 8px 0}
h1{margin:0 0 12px;color:#174b3a;font-size:26px;line-height:1.25}
h2{margin:26px 0 8px;color:#174b3a;font-size:19px}
ul,ol{margin:0;padding-left:24px}
li{margin:5px 0}
a{color:#17694a}
.final{margin:26px 0 0;color:#a3231b;font-weight:600}
</style>
</head>
<body>
<nav>${languages}</nav>
<main>
<h1>${escapeHtml(page.title)}</h1>
<p>${escapeHtml(page.intro)}</p>
<h2>${escapeHtml(page.inAppTitle)}</h2>
${list("ol", page.steps)}
<h2>${escapeHtml(page.requestTitle)}</h2>
<p>${contact} ${escapeHtml(page.requestDetails)}</p>
<h2>${escapeHtml(page.deletedTitle)}</h2>
${list("ul", page.deleted)}
<h2>${escapeHtml(page.keptTitle)}</h2>
<p>${escapeHtml(page.kept)}</p>
<p class="final">${escapeHtml(page.final)}</p>
</main>
</body>
</html>
`;
}

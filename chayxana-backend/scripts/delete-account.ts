import { createInterface } from "node:readline/promises";
import { getFirestore } from "firebase-admin/firestore";
import {
  EXPECTED_FIREBASE_PROJECT_ID,
  getFirebaseApp,
  getFirebaseAuth,
} from "../src/services/firebase.js";
import { runDeleteAccountTool } from "../src/tools/deleteAccountTool.js";

const input = process.argv.slice(2).join(" ").trim();
if (!input) {
  console.log("Kullanım: npm run delete-account -- <e-posta | UID | oyuncu adı>");
  process.exit(1);
}
// Without a person at the keyboard nobody could confirm.
if (!process.stdin.isTTY) {
  console.error("Bu komut yalnızca terminalde, elle onaylanarak çalışır.");
  process.exit(1);
}
if (!process.env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  console.error(
    "Firebase anahtarı gerekli. GOOGLE_APPLICATION_CREDENTIALS değişkenine " +
      "servis hesabı dosyasının yolunu yazın (README: Hesap silme talepleri).",
  );
  process.exit(1);
}

const terminal = createInterface({ input: process.stdin, output: process.stdout });
try {
  console.log(`Proje: ${EXPECTED_FIREBASE_PROJECT_ID}`);
  const app = getFirebaseApp();
  await runDeleteAccountTool(input, {
    firestore: getFirestore(app),
    auth: getFirebaseAuth(),
    print: (line) => console.log(line),
    ask: (question) => terminal.question(question),
  });
} catch (error) {
  console.error("İşlem tamamlanamadı. Aynı komutu tekrar çalıştırmak güvenlidir.", error);
  process.exitCode = 1;
} finally {
  terminal.close();
}

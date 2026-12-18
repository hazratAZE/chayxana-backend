import type { Application, Response } from "express";

const PRIVACY_POLICY = `Çayxana məxfilik məlumatı

Çayxana hesab, dostluq, yazışma, Domino 365 və balans funksiyalarını işlətmək üçün bəzi məlumatlardan istifadə edir.

• Giriş zamanı Firebase Authentication hesabı və dəyişməyən istifadəçi identifikatorunu idarə edir.
• Profil adı və avatar kimi profil məlumatları Firebase/Firestore-da saxlanılır. Axtarış üçün ayrıca kataloqda yalnız ictimai profil sahələri istifadə olunur.
• Dostluq əlaqələri, sorğular və söhbət mesajları bu funksiyaları təmin etmək üçün Firestore-da saxlanılır. Söhbət məzmunu həmin söhbətin iştirakçılarına aiddir.
• Oyun sessiyası zamanı oyun otağı və gediş məlumatları multiplayer serverinə ötürülür. Domino 365 statistikası və balans məlumatları müvafiq server xidmətlərində saxlanıla bilər.
• Reklam göstərildikdə Google Mobile Ads cihaz və reklamla bağlı məlumatları öz xidmət qaydalarına uyğun emal edə bilər.

Bu məlumatlar tətbiqin funksiyalarını işlətmək, hesabı və oyun vəziyyətini qorumaq, fırıldaqçılığın qarşısını almaq və xidmətin etibarlılığını təmin etmək üçün istifadə olunur. Firebase, Google Mobile Ads və digər xidmətlərin məlumat emalı öz məxfilik şərtlərinə tabedir.

Tətbiqdə hesabı silmək üçün ayrıca özünəxidmət funksiyası hazırda təqdim edilmir. Məlumatlarla bağlı sorğu üçün tətbiqin rəsmi yayımlandığı platformadakı developer səhifəsindən müraciət edin. Heç vaxt şifrənizi, SMS kodunu və ya giriş tokenini paylaşmayın.`;

const HELP_SUPPORT = `Kömək və dəstək

• Tətbiq açılmır və ya oyun otağına qoşulmur: internet bağlantısını yoxlayın, tətbiqi yenidən açın və bir qədər sonra təkrar cəhd edin.
• Profil, dostluq və ya söhbətlə bağlı problem: hesabınızın düzgün açıldığını və dostluq sorğusunun qəbul edildiyini yoxlayın.
• Balans və reklam mükafatı: balans səhifəsini yeniləyin. Mükafat təsdiqi serverdən gecikə bilər; eyni reklamı təkrar izləməzdən əvvəl balansı yenidən yoxlayın.
• Problem davam edirsə, tətbiqin rəsmi yayımlandığı platformadakı developer səhifəsindən müraciət edin. Müraciətə problem olan bölməni, baş verdiyi vaxtı və cihaz modelini əlavə edin.

Təhlükəsizliyiniz üçün şifrə, SMS təsdiq kodu, Firebase giriş tokeni və ödəniş məlumatlarını heç kimə göndərməyin.`;

function sendText(response: Response, title: string, body: string): void {
  response.set("Cache-Control", "public, max-age=3600").status(200).json({
    title,
    body,
  });
}

export function registerAppContentRoutes(app: Application): void {
  app.get("/api/app-content/privacy-policy", (_request, response) => {
    sendText(response, "Məxfilik siyasəti", PRIVACY_POLICY);
  });
  app.get("/api/app-content/help-support", (_request, response) => {
    sendText(response, "Kömək və dəstək", HELP_SUPPORT);
  });
}

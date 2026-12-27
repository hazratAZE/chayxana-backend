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

// Shown on the login screen. Keep it true to what the game and server really
// do: stakes and payouts (Domino365Room), rewards, bots and stored data.
const TERMS_AND_PRIVACY = `1. Ümumi qaydalar

Çayxana dostlarla domino oynamaq, yazışmaq və yarışmaq üçün əyləncə oyunudur. Tətbiqdən istifadə etməklə bu qaydaları qəbul edirsiniz. Razı deyilsinizsə, tətbiqdən istifadə etməyin.

2. Hesab

• Oyuna qonaq kimi və ya Google hesabı ilə daxil ola bilərsiniz.
• Qonaq hesabından çıxsanız və ya tətbiqi silsəniz, həmin hesabı, balansı və dostları bərpa etmək mümkün olmaya bilər.
• Hesabınızın təhlükəsizliyinə siz cavabdehsiniz. Şifrənizi, SMS kodunu və ya giriş tokenini heç kimlə paylaşmayın.

3. Coin və almaz

• Coin və almaz yalnız oyun daxilində istifadə olunan virtual vahidlərdir. Onların real pul dəyəri yoxdur, pula çevrilmir, geri satılmır.
• Yeni hesaba başlanğıc balansı verilir. Gündəlik hədiyyə və reklam mükafatı ilə əlavə Coin qazanmaq olar. Bu mükafatların miqdarı və şərtləri dəyişə bilər.

4. Oyun otaqları və mərc

• Otaq qurduqda və ya otağa qoşulduqda otağın məbləği balansınızdan çıxılır. Balans kifayət etmirsə, otağa daxil olmaq olmur.
• Oyun başlamazdan əvvəl otaqdan çıxsanız, məbləğ geri qaytarılır.
• Dörd yerin məbləği ümumi bankı təşkil edir və qalib komandanın iki yeri arasında bərabər bölünür.
• Oyun başladıqdan sonra çıxsanız və ya bağlantınız kəsilib vaxtında qayıtmasanız, məbləği itirirsiniz, yerinizə bot oynayır və həmin oyuna qayıda bilmirsiniz.
• Oyun server tərəfindən dayandırılarsa, məbləğin oyunçulara qaytarılması nəzərdə tutulub.

5. Botlar

Boş yerləri və oyunu tərk edən oyunçuların yerini kompüterin idarə etdiyi botlar tuta bilər. Botlar adi oyunçu adı ilə görünə bilər. Bot qalib gəldikdə onun payı heç kimə ödənilmir.

6. Davranış qaydaları

Qadağandır:
• digər oyunçuları təhqir etmək, hədələmək və ya narahat etmək;
• başqasının adından çıxış etmək, qanunsuz və ya zərərli məzmun paylaşmaq;
• hiylə proqramlarından və ya xətalardan istifadə edib üstünlük qazanmaq;
• Coin və ya hesabları real pula satmaq.
Bu qaydaları pozan hesabın istifadəsi məhdudlaşdırıla bilər.

7. Hansı məlumatlardan istifadə olunur

• Hesab: Firebase Authentication sizə dəyişməyən identifikator verir. Google ilə daxil olduqda Google hesabınızın adı, e-poçtu və profil şəkli haqqında məlumat da ora ötürülür. Google adınız uyğun uzunluqdadırsa, ilkin oyunçu adınız olur; onu profildən dəyişə bilərsiniz.
• Digər oyunçulara görünən məlumat: oyunçu adı, avatar və sıralama cədvəlindəki nəticələr.
• Dostluq sorğuları, dost siyahısı, oyun dəvətləri və söhbət mesajları.
• Oyun gedişləri, Domino 365 statistikası, balans və əməliyyat tarixçəsi.
• Bildiriş göndərmək üçün cihazınızın bildiriş identifikatoru. Hesabdan çıxdıqda tətbiq onu silməyə çalışır.
• Dil, səs və vibrasiya kimi seçimlər cihazınızda saxlanılır.

8. Məlumatlar nə üçün istifadə olunur

Hesabı və oyunu işlətmək, dostluq və söhbəti təmin etmək, bildiriş göndərmək, balansı qorumaq, hiylənin qarşısını almaq və xətaları aradan qaldırmaq üçün.

9. Üçüncü tərəf xidmətləri

Tətbiq Google Firebase (giriş, məlumat bazası, bildirişlər), Google ilə giriş, Google Mobile Ads (reklam) və oyun serverinin yerləşdiyi hostinq xidmətindən istifadə edir. Reklam göstərildikdə Google cihaz və reklamla bağlı məlumatları öz qaydalarına uyğun emal edə bilər.

10. Bildirişlər

Dostluq dəvəti və sistem bildirişlərini Ayarlar bölməsindən söndürə bilərsiniz. Bütün bildirişləri telefonun ayarlarından bağlamaq olar.

11. Məlumatların silinməsi

Tətbiqdə hesabı özünüz silmək funksiyası hazırda yoxdur. Məlumatlarınızla bağlı sorğu üçün tətbiqin rəsmi yayımlandığı platformadakı developer səhifəsindən müraciət edin.

12. Dəyişikliklər və məsuliyyət

Oyun, mükafatlar və bu qaydalar yenilənə bilər; aktual mətn həmişə burada göstərilir. Texniki nasazlıq, yenilənmə və ya internet problemi səbəbindən xidmətdə fasilələr ola bilər.`;

const HELP_SUPPORT = `Kömək və dəstək

• Tətbiq açılmır və ya oyun otağına qoşulmur: internet bağlantısını yoxlayın, tətbiqi yenidən açın və bir qədər sonra təkrar cəhd edin.
• Profil, dostluq və ya söhbətlə bağlı problem: hesabınızın düzgün açıldığını və dostluq sorğusunun qəbul edildiyini yoxlayın.
• Botlar: oyunçu çatmadıqda və ya oyundan çıxanda yerinə bot oynaya bilər.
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
  app.get("/api/app-content/terms-and-privacy", (_request, response) => {
    sendText(response, "Qaydalar və məxfilik", TERMS_AND_PRIVACY);
  });
  app.get("/api/app-content/help-support", (_request, response) => {
    sendText(response, "Kömək və dəstək", HELP_SUPPORT);
  });
}

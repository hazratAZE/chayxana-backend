import type { AppContent } from "./appContent.js";
import { MINIMUM_AGE, SUPPORT_EMAIL } from "./publisher.js";

// The original text; keep the other languages in step with it.
export const az: AppContent = {
  privacyPolicy: {
    title: "Məxfilik siyasəti",
    body: `Çayxana məxfilik məlumatı

Çayxana hesab, dostluq, yazışma, Domino 365, Domino 101 və balans funksiyalarını işlətmək üçün bəzi məlumatlardan istifadə edir.

• Giriş zamanı Firebase Authentication hesabı və dəyişməyən istifadəçi identifikatorunu idarə edir.
• Profil adı və avatar kimi profil məlumatları Firebase/Firestore-da saxlanılır. Axtarış üçün ayrıca kataloqda yalnız ictimai profil sahələri istifadə olunur.
• Dostluq əlaqələri, sorğular və söhbət mesajları bu funksiyaları təmin etmək üçün Firestore-da saxlanılır. Söhbəti yalnız onun iki tərəfi görür. Şikayəti araşdırmaq lazım gələrsə, aid olan mesajları biz də oxuya bilərik.
• Oyun sessiyası zamanı oyun otağı və gediş məlumatları multiplayer serverinə ötürülür. Domino 365 və Domino 101 statistikası və balans məlumatları müvafiq server xidmətlərində saxlanıla bilər.
• Göndərdiyiniz hədiyyələr və xərclədiyiniz almazlar əməliyyat tarixçənizə yazılır. Aldığınız hədiyyələrin növü, sayı və almaz dəyəri profilinizdə və zəngin oyunçular sıralamasında bütün oyunçulara görünür.
• Almaz və Coin paketi aldıqda ödənişi Google Play aparır; kart və ya bank məlumatlarınızı biz görmürük. Paketin adı, sifariş nömrəsi, vaxtı və hesabınızın identifikatoru saxlanılır. Google-a hesabınızın adı yox, yalnız şifrələnmiş işarəsi göndərilir.
• Oyunçudan şikayət etdikdə sizin və həmin oyunçunun adı və identifikatoru, şikayətin səbəbi, vaxtı və aid olduğu otaq və ya söhbət saxlanılır. Bu qeydləri oyunçular görə bilmir.
• Blokladığınız oyunçuların siyahısı saxlanılır. Bloklanan oyunçuya bu barədə bildiriş getmir.
• Reklam göstərildikdə Google Mobile Ads cihaz və reklamla bağlı məlumatları öz xidmət qaydalarına uyğun emal edə bilər.

Bu məlumatlar tətbiqin funksiyalarını işlətmək, hesabı və oyun vəziyyətini qorumaq, fırıldaqçılığın qarşısını almaq, şikayətləri araşdırmaq və xidmətin etibarlılığını təmin etmək üçün istifadə olunur. Firebase, Google Mobile Ads və digər xidmətlərin məlumat emalı öz məxfilik şərtlərinə tabedir.

Çayxana ${MINIMUM_AGE} yaşından kiçiklər üçün deyil və biz onlardan bilərəkdən məlumat toplamırıq. Daha kiçik uşağın hesab açdığını düşünürsünüzsə, ${SUPPORT_EMAIL} ünvanına yazın, hesabı silərik.

Hesabınızı və məlumatlarınızı Profil bölməsində "Hesabı sil" düyməsi ilə özünüz silə bilərsiniz. Məlumatlarla bağlı başqa sorğular üçün ${SUPPORT_EMAIL} ünvanına yazın. Heç vaxt şifrənizi, SMS kodunu və ya giriş tokenini paylaşmayın.`,
  },
  termsAndPrivacy: {
    title: "Qaydalar və məxfilik",
    body: `1. Ümumi qaydalar

Çayxana dostlarla domino oynamaq, yazışmaq və yarışmaq üçün əyləncə oyunudur. Tətbiqdən istifadə etməklə bu qaydaları qəbul edirsiniz. Razı deyilsinizsə, tətbiqdən istifadə etməyin.

2. Hesab

• Tətbiqdən istifadə etmək üçün ən azı ${MINIMUM_AGE} yaşınız olmalıdır. Ölkənizin qanunları tələb edirsə, valideyninizin icazəsi də lazımdır.
• Oyuna qonaq kimi və ya Google hesabı ilə daxil ola bilərsiniz.
• Qonaq hesabından çıxsanız və ya tətbiqi silsəniz, həmin hesabı, balansı və dostları bərpa etmək mümkün olmaya bilər.
• Hesabınızın təhlükəsizliyinə siz cavabdehsiniz. Şifrənizi, SMS kodunu və ya giriş tokenini heç kimlə paylaşmayın.

3. Coin və almaz

• Coin və almaz yalnız oyun daxilində istifadə olunan virtual vahidlərdir. Onların real pul dəyəri yoxdur, pula çevrilmir, geri satılmır.
• Yeni hesaba başlanğıc balansı verilir. Gündəlik hədiyyə, reklam, səviyyə və həftəlik sıralama mükafatı ilə əlavə Coin qazanmaq olar. Bu mükafatların miqdarı və şərtləri dəyişə bilər.
• Almaz və Coin paketləri Google Play vasitəsilə real pulla alına bilər. Ödəniş təsdiqlənəndə paket balansınıza yazılır. Geri qaytarma Google Play qaydalarına əsasən aparılır; pul qaytarıldıqda paketin almaz və Coin-i balansınızdan çıxılır.
• Almazla dostlarınıza və ya oyun masasındakı oyunçulara hədiyyə göndərə bilərsiniz. Göndərilən hədiyyə geri alınmır, almazı qaytarılmır. Alan şəxs hədiyyədən Coin və ya almaz qazanmır.

4. Oyun otaqları və mərc

• Otaq qurduqda və ya otağa qoşulduqda otağın məbləği balansınızdan çıxılır. Balans kifayət etmirsə, otağa daxil olmaq olmur.
• Oyun başlamazdan əvvəl otaqdan çıxsanız, məbləğ geri qaytarılır.
• Otaqdakı bütün yerlərin məbləği ümumi bankı təşkil edir. Dörd nəfərlik oyunda bank qalib komandanın iki yeri arasında bərabər bölünür, iki nəfərlik oyunda isə hamısı qalibə verilir.
• Növbənizin vaxtı bitərsə, yerinizə uyğun bir daş təsadüfi oynanılır. İnternetiniz kəsilsə də, vaxt dayanmır.
• Oyun başladıqdan sonra çıxsanız və ya bağlantınız kəsilib vaxtında qayıtmasanız, məbləği itirirsiniz, yerinizə bot oynayır və həmin oyuna qayıda bilmirsiniz.
• Oyun server tərəfindən dayandırılarsa, məbləğin oyunçulara qaytarılması nəzərdə tutulub.

5. Botlar

Boş yerləri və oyunu tərk edən oyunçuların yerini kompüterin idarə etdiyi botlar tuta bilər. Botlar adi oyunçu kimi ad, avatar və səviyyə ilə görünür. Bot qalib gəldikdə onun payı heç kimə ödənilmir. Botlara hədiyyə göndərmək olmur.

6. Davranış qaydaları

Qadağandır:
• digər oyunçuları təhqir etmək, hədələmək və ya narahat etmək;
• başqasının adından çıxış etmək, qanunsuz və ya zərərli məzmun paylaşmaq;
• hiylə proqramlarından və ya xətalardan istifadə edib üstünlük qazanmaq;
• Coin və ya hesabları real pula satmaq.
Sizi narahat edən oyunçudan tətbiqdə şikayət edə və onu bloklaya bilərsiniz. Şikayətlər araşdırılır; bu qaydaları pozan hesabın istifadəsi məhdudlaşdırıla bilər.

7. Hansı məlumatlardan istifadə olunur

• Hesab: Firebase Authentication sizə dəyişməyən identifikator verir. Google ilə daxil olduqda Google hesabınızın adı, e-poçtu və profil şəkli haqqında məlumat da ora ötürülür. Google adınız uyğun uzunluqdadırsa, ilkin oyunçu adınız olur; onu profildən dəyişə bilərsiniz.
• Digər oyunçulara görünən məlumat: oyunçu adı, avatar, səviyyə, sıralama cədvəlindəki nəticələr və aldığınız hədiyyələr. Masada göndərilən hədiyyəni həmin masadakı hər kəs görür.
• Dostluq sorğuları, dost siyahısı, oyun dəvətləri və söhbət mesajları.
• Oyun gedişləri, Domino 365 və Domino 101 statistikası, səviyyə, balans və əməliyyat tarixçəsi.
• Aldığınız paketlər: paketin adı, Google Play sifariş nömrəsi və vaxtı. Kart məlumatları bizə ötürülmür.
• Göndərdiyiniz hədiyyələr, blokladığınız oyunçular və sizin etdiyiniz və ya haqqınızda edilən şikayətlər: tərəflər, səbəb, vaxt və aid olduğu otaq və ya söhbət.
• Bildiriş göndərmək üçün cihazınızın bildiriş identifikatoru. Hesabdan çıxdıqda tətbiq onu silməyə çalışır.
• Dil, səs və vibrasiya kimi seçimlər cihazınızda saxlanılır.

8. Məlumatlar nə üçün istifadə olunur

Hesabı və oyunu işlətmək, dostluq və söhbəti təmin etmək, bildiriş göndərmək, balansı qorumaq, hiylənin qarşısını almaq, şikayətləri araşdırmaq və xətaları aradan qaldırmaq üçün.

9. Üçüncü tərəf xidmətləri

Tətbiq Google Firebase (giriş, məlumat bazası, bildirişlər), Google ilə giriş, Google Mobile Ads (reklam) və oyun serverinin yerləşdiyi hostinq xidmətindən istifadə edir. Reklam göstərildikdə Google cihaz və reklamla bağlı məlumatları öz qaydalarına uyğun emal edə bilər.

10. Bildirişlər

Dostluq dəvəti və sistem bildirişlərini Ayarlar bölməsindən söndürə bilərsiniz. Bütün bildirişləri telefonun ayarlarından bağlamaq olar.

11. Məlumatların silinməsi

Profil bölməsində "Hesabı sil" düyməsi ilə hesabınızı istənilən vaxt silə bilərsiniz. Profil, balans, statistika, dostluqlar, söhbətlər (qarşı tərəfdə də), aldığınız hədiyyələr, bloklamalar və şikayət qeydləri həmişəlik silinir və bərpa olunmur. Yalnız oyunların sizi göstərməyən nəticələri, başqalarının profilindəki hədiyyə sayları və hesabınızla əlaqəsi silinmiş alış qeydləri qala bilər. Başqa sorğular üçün ${SUPPORT_EMAIL} ünvanına yazın.

12. Dəyişikliklər və məsuliyyət

Oyun, mükafatlar və bu qaydalar yenilənə bilər; aktual mətn həmişə burada göstərilir. Texniki nasazlıq, yenilənmə və ya internet problemi səbəbindən xidmətdə fasilələr ola bilər.`,
  },
  helpSupport: {
    title: "Kömək və dəstək",
    body: `Kömək və dəstək

• Tətbiq açılmır və ya oyun otağına qoşulmur: internet bağlantısını yoxlayın, tətbiqi yenidən açın və bir qədər sonra təkrar cəhd edin.
• Profil, dostluq və ya söhbətlə bağlı problem: hesabınızın düzgün açıldığını və dostluq sorğusunun qəbul edildiyini yoxlayın.
• Botlar: oyunçu çatmadıqda və ya oyundan çıxanda yerinə bot oynaya bilər.
• Oyunda bağlantınız kəsildi: ekranın yuxarısındakı vaxt bitməmiş internetə qayıdın, tətbiq oyuna özü qoşulur.
• Sizi narahat edən oyunçu: söhbətdə sağ yuxarıdakı menyudan, oyun masasında oyunçuya toxunaraq şikayət edin. Bloklamaq üçün söhbət menyusundan və ya oyunçu kartından, blokdan çıxarmaq üçün Ayarlar bölməsindən istifadə edin.
• Balans və reklam mükafatı: balans səhifəsini yeniləyin. Mükafat təsdiqi serverdən gecikə bilər; eyni reklamı təkrar izləməzdən əvvəl balansı yenidən yoxlayın.
• Problem davam edirsə, ${SUPPORT_EMAIL} ünvanına yazın. Müraciətə problem olan bölməni, baş verdiyi vaxtı və cihaz modelini əlavə edin.

Təhlükəsizliyiniz üçün şifrə, SMS təsdiq kodu, Firebase giriş tokeni və ödəniş məlumatlarını heç kimə göndərməyin.`,
  },
};

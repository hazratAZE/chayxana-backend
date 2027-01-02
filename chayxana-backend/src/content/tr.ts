import type { AppContent } from "./appContent.js";
import { MINIMUM_AGE, SUPPORT_EMAIL } from "./publisher.js";

export const tr: AppContent = {
  privacyPolicy: {
    title: "Gizlilik politikası",
    body: `Çayxana gizlilik bilgilendirmesi

Çayxana; hesap, arkadaşlık, mesajlaşma, Domino 365, Domino 101 ve bakiye özelliklerini çalıştırmak için bazı verileri kullanır.

• Giriş sırasında Firebase Authentication, hesabınızı ve değişmeyen kullanıcı kimliğinizi yönetir.
• Ad ve avatar gibi profil bilgileri Firebase/Firestore'da saklanır. Oyuncu araması için ayrıca bir dizinde yalnızca herkese açık profil alanları tutulur.
• Arkadaşlıklar, istekler ve sohbet mesajları bu özellikleri sunmak için Firestore'da saklanır. Sohbeti yalnızca iki tarafı görür. Bir şikâyeti incelemek gerekirse ilgili mesajları biz de okuyabiliriz.
• Oyun sırasında oda ve hamle bilgileri çok oyunculu sunucuya gönderilir. Domino 365 ve Domino 101 istatistikleri ve bakiye bilgileri ilgili sunucu hizmetlerinde saklanabilir.
• Gönderdiğiniz hediyeler ve harcadığınız elmaslar işlem geçmişinize yazılır. Aldığınız hediyelerin türü, sayısı ve elmas değeri profilinizde ve zengin oyuncular sıralamasında tüm oyunculara görünür.
• Elmas ve Coin paketi aldığınızda ödemeyi Google Play yürütür; kart veya banka bilgilerinizi biz görmeyiz. Paketin adı, sipariş numarası, zamanı ve hesabınızın kimliği saklanır. Google'a hesabınızın adı değil, yalnızca şifrelenmiş bir işareti gönderilir.
• Bir oyuncuyu şikâyet ettiğinizde sizin ve o oyuncunun adı ve kimliği, şikâyet nedeni, zamanı ve ilgili oda veya sohbet kaydedilir. Bu kayıtları oyuncular göremez.
• Engellediğiniz oyuncuların listesi saklanır. Engellenen oyuncuya bu bildirilmez.
• Reklam gösterildiğinde Google Mobile Ads, cihaz ve reklamla ilgili verileri kendi koşullarına göre işleyebilir.

Bu veriler uygulamanın özelliklerini çalıştırmak, hesabı ve oyun durumunu korumak, dolandırıcılığı önlemek, şikâyetleri incelemek ve hizmetin güvenilirliğini sağlamak için kullanılır. Firebase, Google Mobile Ads ve diğer hizmetlerin veri işlemesi kendi gizlilik koşullarına tabidir.

Çayxana ${MINIMUM_AGE} yaşından küçükler için değildir ve onlardan bilerek veri toplamayız. Daha küçük bir çocuğun hesap açtığını düşünüyorsanız ${SUPPORT_EMAIL} adresine yazın, hesabı sileriz.

Hesabınızı ve verilerinizi Profil bölümündeki "Hesabı sil" düğmesiyle kendiniz silebilirsiniz. Verilerinizle ilgili diğer talepler için ${SUPPORT_EMAIL} adresine yazın. Şifrenizi, SMS kodunuzu veya giriş anahtarınızı asla paylaşmayın.`,
  },
  termsAndPrivacy: {
    title: "Kurallar ve gizlilik",
    body: `1. Genel kurallar

Çayxana; arkadaşlarla domino oynamak, mesajlaşmak ve yarışmak için bir eğlence oyunudur. Uygulamayı kullanarak bu kuralları kabul etmiş olursunuz. Kabul etmiyorsanız uygulamayı kullanmayın.

2. Hesap

• Uygulamayı kullanmak için en az ${MINIMUM_AGE} yaşında olmalısınız. Ülkenizin yasaları gerektiriyorsa ebeveyninizin izni de gerekir.
• Oyuna misafir olarak veya Google hesabıyla girebilirsiniz.
• Misafir hesabından çıkarsanız veya uygulamayı silerseniz o hesabı, bakiyesini ve arkadaşlarını geri getirmek mümkün olmayabilir.
• Hesabınızın güvenliğinden siz sorumlusunuz. Şifrenizi, SMS kodunuzu veya giriş anahtarınızı kimseyle paylaşmayın.

3. Coin ve elmas

• Coin ve elmas yalnızca oyun içinde kullanılan sanal birimlerdir. Gerçek para değerleri yoktur, paraya çevrilemez ve geri satılamaz.
• Yeni hesaba başlangıç bakiyesi verilir. Günlük hediye, reklam, seviye ve haftalık sıralama ödülleriyle ek Coin kazanılabilir. Bu ödüllerin miktarı ve koşulları değişebilir.
• Elmas ve Coin paketleri Google Play üzerinden gerçek parayla alınabilir. Ödeme onaylandığında paket bakiyenize eklenir. İadeler Google Play kurallarına göre yapılır; para iade edildiğinde paketin elmas ve Coin'i bakiyenizden düşülür.
• Elmasla arkadaşlarınıza veya oyun masasındaki oyunculara hediye gönderebilirsiniz. Gönderilen hediye geri alınamaz, elması iade edilmez. Alan kişi hediyeden Coin veya elmas kazanmaz.

4. Oyun odaları ve bahis

• Oda kurduğunuzda veya bir odaya katıldığınızda odanın tutarı bakiyenizden düşülür. Bakiyeniz yetersizse odaya giremezsiniz.
• Oyun başlamadan odadan çıkarsanız tutar iade edilir.
• Odadaki tüm koltukların tutarı ortak havuzu oluşturur. Dört kişilik oyunda havuz kazanan takımın iki koltuğu arasında eşit bölünür, iki kişilik oyunda ise tamamı kazanana verilir.
• Sıra süreniz dolarsa sizin yerinize uygun bir taş rastgele oynanır. İnternetiniz kesilse de süre işlemeye devam eder.
• Oyun başladıktan sonra çıkarsanız veya bağlantınız kesilip zamanında dönmezseniz tutarı kaybedersiniz, yerinize bot oynar ve o oyuna geri dönemezsiniz.
• Oyun sunucu tarafından durdurulursa tutarın oyunculara iade edilmesi öngörülür.

5. Botlar

Boş koltukları ve oyundan ayrılan oyuncuların yerini bilgisayarın yönettiği botlar alabilir. Botlar sıradan bir oyuncu gibi ad, avatar ve seviyeyle görünür. Bot kazandığında payı kimseye ödenmez. Botlara hediye gönderilemez.

6. Davranış kuralları

Şunlar yasaktır:
• diğer oyunculara hakaret etmek, onları tehdit veya rahatsız etmek;
• başkasının kimliğine bürünmek, yasa dışı veya zararlı içerik paylaşmak;
• hile programlarını veya hataları kullanarak üstünlük sağlamak;
• Coin veya hesapları gerçek parayla satmak.
Sizi rahatsız eden oyuncuyu uygulamadan şikâyet edebilir ve engelleyebilirsiniz. Şikâyetler incelenir; bu kuralları ihlal eden hesabın kullanımı kısıtlanabilir.

7. Hangi veriler kullanılır

• Hesap: Firebase Authentication size değişmeyen bir kimlik verir. Google ile giriş yaptığınızda Google hesabınızın adı, e-posta adresi ve profil resmi de ona iletilir. Google adınızın uzunluğu uygunsa ilk oyuncu adınız olur; bunu profilinizden değiştirebilirsiniz.
• Diğer oyunculara görünen veriler: oyuncu adı, avatar, seviye, sıralamadaki sonuçlar ve aldığınız hediyeler. Masada gönderilen hediyeyi o masadaki herkes görür.
• Arkadaşlık istekleri, arkadaş listesi, oyun davetleri ve sohbet mesajları.
• Oyun hamleleri, Domino 365 ve Domino 101 istatistikleri, seviye, bakiye ve işlem geçmişi.
• Aldığınız paketler: paketin adı, Google Play sipariş numarası ve zamanı. Kart bilgileri bize iletilmez.
• Gönderdiğiniz hediyeler, engellediğiniz oyuncular ve yaptığınız veya hakkınızda yapılan şikâyetler: taraflar, neden, zaman ve ilgili oda veya sohbet.
• Bildirim göndermek için cihazınızın bildirim kimliği. Hesaptan çıktığınızda uygulama onu silmeye çalışır.
• Dil, ses ve titreşim gibi tercihler cihazınızda saklanır.

8. Veriler ne için kullanılır

Hesabı ve oyunu çalıştırmak, arkadaşlık ve sohbeti sağlamak, bildirim göndermek, bakiyeyi korumak, hileyi önlemek, şikâyetleri incelemek ve hataları gidermek için.

9. Üçüncü taraf hizmetleri

Uygulama Google Firebase (giriş, veritabanı, bildirimler), Google ile giriş, Google Mobile Ads (reklam) ve oyun sunucusunun bulunduğu barındırma hizmetini kullanır. Reklam gösterildiğinde Google, cihaz ve reklamla ilgili verileri kendi kurallarına göre işleyebilir.

10. Bildirimler

Arkadaş davetlerini ve sistem bildirimlerini Ayarlar bölümünden kapatabilirsiniz. Tüm bildirimler telefonun ayarlarından kapatılabilir.

11. Verilerin silinmesi

Profil bölümündeki "Hesabı sil" düğmesiyle hesabınızı istediğiniz zaman silebilirsiniz. Profil, bakiye, istatistikler, arkadaşlıklar, sohbetler (karşı tarafta da), aldığınız hediyeler, engellemeler ve şikâyet kayıtları kalıcı olarak silinir ve geri getirilemez. Yalnızca sizi göstermeyen oyun sonuçları, başkalarının profilindeki hediye sayıları ve hesabınızla bağlantısı silinmiş satın alma kayıtları kalabilir. Diğer talepler için ${SUPPORT_EMAIL} adresine yazın.

12. Değişiklikler ve sorumluluk

Oyun, ödüller ve bu kurallar güncellenebilir; güncel metin her zaman burada gösterilir. Teknik arıza, güncelleme veya internet sorunları nedeniyle hizmette kesintiler olabilir.`,
  },
  helpSupport: {
    title: "Yardım ve destek",
    body: `Yardım ve destek

• Uygulama açılmıyor veya oyun odasına bağlanmıyor: internet bağlantınızı kontrol edin, uygulamayı yeniden açın ve biraz sonra tekrar deneyin.
• Profil, arkadaşlık veya sohbetle ilgili sorun: hesabınıza doğru giriş yaptığınızı ve arkadaşlık isteğinin kabul edildiğini kontrol edin.
• Botlar: oyuncu eksik olduğunda veya oyundan çıktığında yerine bot oynayabilir.
• Oyunda bağlantınız kesildi: ekranın üstündeki süre dolmadan internete dönün, uygulama oyuna kendisi bağlanır.
• Sizi rahatsız eden oyuncu: sohbette sağ üstteki menüden, oyun masasında oyuncuya dokunarak şikâyet edin. Engellemek için sohbet menüsünü veya oyuncu kartını, engeli kaldırmak için Ayarlar bölümünü kullanın.
• Bakiye ve reklam ödülü: bakiye sayfasını yenileyin. Ödülün sunucuda onaylanması gecikebilir; aynı reklamı tekrar izlemeden önce bakiyenizi yeniden kontrol edin.
• Sorun devam ederse ${SUPPORT_EMAIL} adresine yazın. Sorunun olduğu bölümü, ne zaman yaşandığını ve cihaz modelinizi ekleyin.

Güvenliğiniz için şifrenizi, SMS doğrulama kodunuzu, Firebase giriş anahtarınızı ve ödeme bilgilerinizi kimseye göndermeyin.`,
  },
};

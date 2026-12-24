import type { Dictionary } from "../translate.ts";

/** The guided demo: a hotel story told to a receptionist, who plays the desk and the guest. */
export const demo: Dictionary = {
  // The start
  "Arrha: guided demo": "Arrha: rehberli demo",
  "Guided demo, about 2 minutes": "Rehberli demo, yaklaşık 2 dakika",
  "Try a hotel hold. You play both sides.": "Otelde ön provizyonu deneyin. İki taraf da sizsiniz.",
  "A hold sets money aside without taking it, like a hotel does with your card at check-in. Here it works with dollars on your phone.":
    "Ön provizyon parayı çekmez, yalnızca kenara ayırır; otelin girişte kartınızdan aldığı ön provizyon gibi. Burada aynısı telefonunuzdaki dolarlarla çalışır.",
  "The front desk asks to hold $200": "Resepsiyon 200 $ ön provizyon ister",
  "You, the guest, approve with Face ID or fingerprint":
    "Siz, misafir olarak Face ID veya parmak iziyle onaylarsınız",
  "The front desk charges $140 for the stay": "Resepsiyon konaklama için 140 $ tahsil eder",
  "The other $60 is yours again, right away": "Kalan 60 $ anında yeniden kullanılabilir",
  "The front desk is on the left, the guest's phone on the right.":
    "Solda resepsiyon, sağda misafirin telefonu var.",
  "Same phone for both roles. We tell you when to switch.":
    "İki rol de bu telefonda. Ne zaman geçeceğinizi biz söyleriz.",
  "Amounts are test USDC, no real money.": "Tutarlar test USDC, gerçek para yok.",
  "Start at the front desk": "Resepsiyondan başla",
  "Guided demo steps": "Rehberli demonun adımları",
  "Your turn": "Sıra sizde",
  "The guest's phone": "Misafirin telefonu",
  "The guest's phone: the Arrha wallet": "Misafirin telefonu: Arrha cüzdanı",
  "The hotel's request shows up here first. No wallet needed yet.":
    "Otelin isteği önce burada görünür. Şimdilik cüzdan gerekmez.",
  // Step 1: the request
  "Hotel Galata, front desk": "Hotel Galata resepsiyonu",
  "Hotel Galata, Room 204": "Hotel Galata, Oda 204",
  "Ask Room 204 for a hold": "Oda 204'ten ön provizyon isteyin",
  "The other ending: a hold nobody charges": "Diğer son: kimsenin tahsil etmediği ön provizyon",
  Guest: "Misafir",
  "Room 204": "Oda 204",
  "Hold up to": "Ön provizyon tutarı",
  "Until##term": "Süre",
  "A real 3-minute hold, so it ends while you watch":
    "Gerçek, 3 dakikalık bir ön provizyon; süresi siz izlerken dolar",
  "A one-hour demo stay": "Bir saatlik demo konaklaması",
  "Filled in for the demo.": "Demo için hazır dolduruldu.",
  "Nothing is taken from the guest now. The money stays in their wallet, set aside for you.":
    "Şimdi misafirden para çekilmez. Tutar cüzdanında kalır, sizin için ayrılır.",
  "First time here: this also sets up the front desk’s test account, right on this page.":
    "İlk kez buradasınız: resepsiyonun test hesabı da hemen bu sayfada hazırlanır.",
  "Setting up the front desk…": "Resepsiyon hazırlanıyor…",
  "Setting up the front desk… a few seconds, once per tab.":
    "Resepsiyon hazırlanıyor… Birkaç saniye sürer, her sekmede bir kez yapılır.",
  "Sending the request to Room 204…": "İstek Oda 204'e gönderiliyor…",
  "Sending…": "Gönderiliyor…",
  "Ask to hold {amount}": "{amount} ön provizyon iste",
  "Request sent to Room 204 for {amount}.": "Oda 204'e {amount} tutarında istek gönderildi.",
  "Nothing was sent to the guest.": "Misafire bir şey gönderilmedi.",
  // Step 2: waiting for the guest
  "Request sent to Room 204": "İstek Oda 204'e gönderildi",
  "Waiting for the guest to approve {amount}": "Misafirin onayı bekleniyor: {amount}",
  "You see it here the moment they do.": "Onayladığı anda burada görürsünüz.",
  "In real life the guest gets this on their own phone.":
    "Gerçekte bu istek misafirin kendi telefonuna gelir.",
  "Here the phone on the right is theirs.": "Burada sağdaki telefon misafirin.",
  "Here you play them on this one.": "Burada misafiri de bu telefonda siz oynarsınız.",
  "Switch to guest": "Misafire geç",
  "Use a second phone instead": "Bunun yerine ikinci bir telefon kullan",
  "Use a real second phone instead": "Bunun yerine gerçek bir ikinci telefon kullan",
  "QR code of the guest's link": "Misafir bağlantısının QR kodu",
  "Scan it with a second phone to be the guest there. This screen updates when they approve.":
    "İkinci bir telefonla okutun, misafir orada siz olun. Onay gelince bu ekran güncellenir.",
  "The request ran out": "İsteğin süresi doldu",
  "Nobody answered in time, so nothing is held.":
    "Kimse zamanında yanıt vermedi, para bloke edilmedi.",
  "The guest can no longer approve this request. Send a new one to go on.":
    "Misafir bu isteği artık onaylayamaz. Devam etmek için yeni bir istek gönderin.",
  "Ask for a new hold": "Yeni ön provizyon iste",
  "{charged} was charged once. {left} is still held.":
    "{charged} bir kez tahsil edildi. {left} hâlâ blokede.",
  "Release the rest and it is the guest's again right away.":
    "Kalanı serbest bırakın, hemen yeniden misafirin olur.",
  "Release {amount} to the guest": "{amount} tutarını misafire serbest bırak",
  "Your demo": "Demonuz",
  "Reading where the hold stands…": "Ön provizyonun durumu okunuyor…",
  "The guest said no": "Misafir reddetti",
  "Nothing was held and nothing moved.": "Para bloke edilmedi, hareket de etmedi.",
  "A guest can always decline. The hotel would ask again or take another payment.":
    "Misafir her zaman reddedebilir. Otel yeniden isteyebilir ya da başka bir ödeme yöntemi önerebilir.",
  "Run it again": "Baştan oyna",
  // Step 3: the charge
  "Charge the stay": "Konaklamayı tahsil edin",
  "Guest approved. {amount} is held for you.":
    "Misafir onayladı. {amount} sizin için bloke edildi.",
  "The guest's money stays in their wallet until you charge.":
    "Siz tahsil edene kadar para misafirin cüzdanında kalır.",
  "Checking the hold on the network before you can charge it…":
    "Tahsilattan önce ön provizyon ağ üzerinde doğrulanıyor…",
  "Final amount for the stay": "Konaklama için kesin tutar",
  "Up to {amount}. The rest goes back to the guest right away.":
    "En fazla {amount}. Kalanı misafir için hemen serbest kalır.",
  "Demo only shortcuts": "Yalnızca demoya özel kısayollar",
  "Demo only": "Yalnızca demo",
  "Finish the stay ({amount})": "Konaklamayı bitir ({amount})",
  "Try to overcharge ({amount})": "Fazla tahsilat dene ({amount})",
  "Skip to expiry": "Süreyi atla",
  "<b>The network's clock cannot be skipped.</b> This hold runs until {time}, and nothing here can make it end sooner.":
    "<b>Ağın saati ileri alınamaz.</b> Bu ön provizyonun süresi saat {time} itibarıyla dolar; buradaki hiçbir şey bunu öne çekemez.",
  "To see the expiry ending for real, release this hold (nothing is charged, all {left} goes back to the guest now) and start a new 3-minute hold of {amount}. The guest approves it, nobody charges it, and it ends by itself while you watch.":
    "Süre dolunca ne olduğunu gerçekten görmek için bu ön provizyonu serbest bırakın (tahsilat yapılmaz, {left} misafir için hemen serbest kalır) ve {amount} tutarında 3 dakikalık yeni bir ön provizyon başlatın. Misafir onaylar, kimse tahsil etmez, süre siz izlerken kendiliğinden dolar.",
  "Release and start a 3-minute hold": "Serbest bırak, 3 dakikalığını başlat",
  "Releasing…": "Serbest bırakılıyor…",
  "Charge {amount}": "{amount} tahsil et",
  "Charge {amount}?": "{amount} tahsil edilsin mi?",
  "Charge {amount} and release {rest} to the guest?":
    "Misafirden {amount} tahsil edilip {rest} serbest bırakılsın mı?",
  "The guest approved {amount}. The network will refuse it, and nothing will move.":
    "Misafir {amount} için onay verdi. Ağ fazlasını reddeder, para hareketi olmaz.",
  "The charge is final. The rest is the guest's again at once.":
    "Tahsilat geri alınamaz. Kalanı misafir hemen yeniden kullanabilir.",
  "Charging…": "Tahsil ediliyor…",
  "Charge the final amount": "Kesin tutarı tahsil et",
  "Charged {amount}.": "{amount} tahsil edildi.",
  "Nothing moved.": "Para hareketi olmadı.",
  "Check the hold before trying again.": "Tekrar denemeden önce ön provizyonu kontrol edin.",
  "{amount} was not charged": "{amount} tahsil edilmedi",
  "The network said no. Nothing moved.": "Ağ izin vermedi. Para hareketi olmadı.",
  "The guest approved up to {amount}. Anything above it is refused by the network itself, not just this page.":
    "Misafir en fazla {amount} için onay verdi. Fazlasını yalnızca bu sayfa değil, ağın kendisi de reddeder.",
  "This limit is the guest's guarantee. The hotel can take less than the hold, never more.":
    "Bu limit misafirin güvencesidir. Otel daha azını tahsil edebilir, fazlasını asla.",
  "Charge {amount} instead": "Bunun yerine {amount} tahsil et",
  Details: "Ayrıntılar",
  Back: "Geri",
  // Step 4: how it ended
  "{amount} charged": "{amount} tahsil edildi",
  "Released in full": "Tamamı serbest bırakıldı",
  "{charged} charged. {back} went back to the guest.":
    "{charged} tahsil edildi. {back} misafir için serbest kaldı.",
  "Nothing charged. {back} went back to the guest.":
    "Tahsilat yapılmadı. {back} misafir için serbest kaldı.",
  "Paid to Hotel Galata just now. The hold is closed.":
    "Ödeme az önce Hotel Galata'ya geçti. Ön provizyon kapandı.",
  "The hold": "Ön provizyon",
  "See what the guest sees": "Misafirin ekranını gör",
  "Look at the guest's phone on the right, then <a>finish the story</a>.":
    "Sağdaki misafir telefonuna bakın, sonra <a>hikâyeyi bitirin</a>.",
  "Nothing to press": "Basmanız gereken bir şey yok",
  "The guest approved {amount}. Now nobody charges it.":
    "Misafir {amount} için onay verdi. Bu kez kimse tahsil etmiyor.",
  "The hold ends by itself at {time}, in {left}. Then all of it is the guest's again.":
    "Süre, saat {time} itibarıyla kendiliğinden dolar (kalan: {left}). Sonra misafir tutarın tamamını yeniden kullanabilir.",
  "The hold ends by itself at {time}. Then all of it is the guest's again.":
    "Süre, saat {time} itibarıyla kendiliğinden dolar. Sonra misafir tutarın tamamını yeniden kullanabilir.",
  "A hotel that forgets to charge does not keep the guest's money. This is a real hold on the network clock; nothing here speeds it up.":
    "Otel tahsil etmeyi unutursa misafirin parası bloke kalmaz. Bu, ağın saatiyle işleyen gerçek bir ön provizyon; burada hiçbir şey onu hızlandırmaz.",
  "The hold ended": "Ön provizyonun süresi doldu",
  "Nothing was charged.": "Tahsilat yapılmadı.",
  "The time ran out, so all {amount} went back to the guest on its own.":
    "Süre dolunca tutarın tamamı ({amount}) misafir için kendiliğinden serbest kaldı.",
  // The end
  "Story complete": "Hikâye tamamlandı",
  "That was a hold.": "Ön provizyon işte bu.",
  "The money never left the guest's wallet until the hotel charged.":
    "Otel tahsil edene kadar para misafirin cüzdanından hiç çıkmadı.",
  "The hotel could take less than the hold, never more: $201 of $200 is refused.":
    "Otel onaylanandan azını tahsil edebilirdi, fazlasını asla: onay 200 $ ise 201 $ reddedilir.",
  "A hold nobody charges ends by itself, and all of it comes back.":
    "Kimse tahsil etmezse ön provizyon kendiliğinden biter, tutarın tamamı yeniden kullanılabilir.",
  "The rest came back the moment the hotel charged. No waiting for a refund.":
    "Otel tahsil ettiği anda kalanı serbest kaldı. İade beklemek yok.",
  "Each run uses test USDC from the guest's wallet. A new wallet starts with $250.":
    "Her tur misafirin cüzdanındaki test USDC'yi kullanır. Yeni bir cüzdan 250 $ ile başlar.",
  "The guest's wallet has {amount} free now.": "Misafirin kullanılabilir bakiyesi şu an {amount}.",
  "Another $200 run needs more than that. The wallet can top up every 6 hours, and a new one starts with $250.":
    "200 $ ile bir tur daha için bu yetmez. Cüzdan 6 saatte bir 250 dolara tamamlanabilir, yeni bir cüzdan da 250 $ ile başlar.",
  "Try the other ending (expiry)": "Diğer sonu dene (süre dolumu)",
  "Try the charge ending": "Tahsilatlı sonu dene",
  "Back to the beta home": "Beta ana sayfasına dön",
};

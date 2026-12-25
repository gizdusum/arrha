import type { Dictionary } from "../translate.ts";

/** The front desk, its settlement page, the beta home and the app's frame. */
export const desk: Dictionary = {
  // The app's frame
  "Beta app": "Beta uygulaması",
  "Closed beta on Stellar testnet": "Stellar testnet üzerinde kapalı beta",
  "Stellar testnet. No real funds.": "Stellar testnet (test ağı). Gerçek para yok.",
  "Testnet prototype. Built on Stellar. Not audited. Test USDC only, no real funds.":
    "Testnet prototipi. Stellar üzerinde geliştirildi. Bağımsız denetimi yapılmadı. Yalnızca test USDC, gerçek para yok.",
  "Stellar testnet. Test USDC only, no real money. Built on Stellar.":
    "Stellar testnet (test ağı). Yalnızca test USDC, gerçek para yok. Stellar üzerinde geliştirildi.",
  Overview: "Genel bakış",
  "Front desk": "Resepsiyon",
  "Guest wallet": "Misafir cüzdanı",
  "Home##nav": "Başlangıç",
  "Desk##nav": "Resepsiyon",
  "Guest##nav": "Misafir",
  "Back to the site": "Siteye dön",
  "Leave the beta": "Betadan çık",
  More: "Diğer",
  "Start here: what a hold is, in four steps": "Buradan başlayın: dört adımda ön provizyon",
  "Ask for a hold, then charge the final amount":
    "Ön provizyon isteyin, sonra kesin tutarı tahsil edin",
  "Approve holds and see your balance": "Ön provizyonları onaylayın, bakiyenizi görün",

  // The beta home
  "Arrha: beta workspace": "Arrha: beta alanı",
  "Beta workspace": "Beta alanı",
  "Test money only, no real dollars": "Yalnızca test parası, gerçek dolar yok",
  "A hotel deposit from both sides, in about two minutes. You play the desk and the guest.":
    "Bir otel depozitosunu yaklaşık iki dakikada iki taraftan da deneyin. Hem resepsiyon hem misafir sizsiniz.",
  "Try it · room 204": "Deneyin · Oda 204",
  "Check in at Hotel Galata": "Hotel Galata'ya giriş",
  "The hold, step by step": "Adım adım ön provizyon",
  "Request##step": "İstek",
  "Guest approves": "Misafir onayı",
  "Charge##step": "Tahsilat",
  "Done##step": "Tamamlandı",
  "test USDC": "test USDC",
  "The desk asks to hold the deposit.": "Resepsiyon, depozito için ön provizyon ister.",
  "Face ID <small>or fingerprint</small>": "Face ID <small>veya parmak izi</small>",
  "The money stays in the guest's wallet.": "Para misafirin cüzdanında kalır.",
  "At checkout, only what was used.": "Çıkışta yalnızca kullanılan kadarı.",
  "The rest is free again for the guest.": "Kalanı misafir yeniden kullanabilir.",
  "Start the guided demo": "Rehberli demoyu başlat",
  "Start at the front desk": "Resepsiyondan başla",
  "Open the guest wallet beside it": "Misafir cüzdanını yan yana aç",
  "(opens in a new window)": "(yeni pencerede açılır)",
  "Open the guest wallet": "Misafir cüzdanını aç",
  "Try to charge $201 of the $200": "200 $ onaylandı, 201 $ tahsil etmeyi deneyin",
  "The guest approved $200, so the network refuses $201 and nothing moves. The limit is kept by the network itself, not by this page.":
    "Misafir 200 $ onayladı. Ağ 201 $ tahsilatı reddeder, para hareketi olmaz. Limiti bu sayfa değil, ağın kendisi korur.",
  "Guest wallet on your phone": "Misafir cüzdanı telefonunuzda",
  "Your own QR: scan it to open the wallet on your phone, already unlocked, no beta code to type. It renews itself every few minutes.":
    "Bu QR kodu size özel: okutun, cüzdan telefonunuzda beta kodu sormadan açılsın. Kod birkaç dakikada bir yenilenir.",
  "Scan to open the wallet on your phone.": "Cüzdanı telefonunuzda açmak için okutun.",
  "Could not draw the QR code. Use the link instead.":
    "QR kodu oluşturulamadı. Bunun yerine bağlantıyı kullanın.",
  "Recent holds": "Son ön provizyonlar",
  "All holds at the desk": "Resepsiyondaki tüm ön provizyonlar",
  "Reading this browser's holds…": "Bu tarayıcıdaki ön provizyonlar yükleniyor…",
  "No holds yet": "Henüz ön provizyon yok",
  "Your first hotel hold will show up here.": "İlk otel ön provizyonunuz burada görünecek.",
  "Hold##noun": "Ön provizyon",
  "Waiting for the guest": "Misafir bekleniyor",
  Declined: "Reddedildi",
  Withdrawn: "İptal edildi",
  Held: "Bloke",
  Charged: "Tahsil edildi",
  Released: "Serbest bırakıldı",
  Expired: "Süresi doldu",

  // The desk
  "Arrha: merchant console": "Arrha: işletme paneli",
  "Ask for a hold, the guest approves with Face ID or fingerprint, then charge the real amount.":
    "Ön provizyon isteyin, misafir Face ID veya parmak iziyle onaylasın, sonra kesin tutarı tahsil edin.",
  "Settlement (Fystack)": "Hesaba aktarım (Fystack)",
  "Go to open holds": "Açık ön provizyonlara git",
  "{name}: progress": "{name}: ilerleme",
  Progress: "İlerleme",
  "{name}: the guest approved {amount}.": "{name}: misafir {amount} için onay verdi.",
  "A request": "Bir istek",
  "Open holds": "Açık ön provizyonlar",
  Closed: "Kapananlar",
  "Live · checks every 15 s": "15 sn'de bir yenilenir",
  "Could not refresh the list: {error} It may be out of date; it retries every 15 s.":
    "Liste yenilenemedi: {error} Gördüğünüz liste güncel olmayabilir; 15 saniyede bir yeniden denenir.",
  "The test network was reset": "Test ağı sıfırlandı",
  "Stellar starts its test network over a few times a year. The holds this desk had are gone with it, so they are no longer listed. Test money only, nothing real is lost. New holds work as usual.":
    "Stellar test ağını yılda birkaç kez sıfırlar. Bu resepsiyonun ön provizyonları da silindi, bu yüzden artık listede yoklar. Yalnızca test parası; gerçek bir kaybınız yok. Yeni ön provizyonlar her zamanki gibi çalışır.",
  "Got it": "Anladım",
  "Loading this desk’s holds…": "Resepsiyonun ön provizyonları yükleniyor…",
  "No open holds. New requests appear here as soon as you create them.":
    "Açık ön provizyon yok. Yeni istekler oluşturduğunuz anda burada görünür.",
  "Show fewer": "Daha az göster",
  "Show all {count}": "Tümünü göster ({count})",
  "Desk details": "Resepsiyon ayrıntıları",
  "Charges are paid to the desk’s Stellar testnet account":
    "Tahsilatlar resepsiyonun Stellar testnet hesabına geçer:",
  "Demo desk key: this tab only. Closing the tab starts a new demo desk.":
    "Demo resepsiyon anahtarı yalnızca bu sekmede geçerlidir. Sekmeyi kapatırsanız yeni bir demo resepsiyon başlar.",
  "Set up this front desk": "Resepsiyonu hazırlayın",
  "Checking this desk’s testnet account…": "Resepsiyonun testnet hesabı kontrol ediliyor…",
  "The desk needs its own test account, so the money it charges has somewhere to land. Setting it up takes about 10 seconds. Test money only, no real money.":
    "Tahsil edilen paranın geçeceği bir test hesabı gerekiyor. Hazırlamak yaklaşık 10 saniye sürer. Yalnızca test parası, gerçek para yok.",
  "Setting up on testnet…": "Testnet üzerinde hazırlanıyor…",
  "Set up the front desk": "Resepsiyonu hazırla",
  "Finish setting up": "Hazırlığı tamamla",
  "The page was reloaded before the front desk was ready.":
    "Resepsiyon hazır olmadan sayfa yenilendi.",
  "Nothing is lost: this is still the same desk. Finish setting it up here.":
    "Hiçbir şey kaybolmadı, resepsiyonunuz aynı. Hazırlığı buradan tamamlayın.",
  "Nothing is lost. The button below finishes the setup and sends the request.":
    "Hiçbir şey kaybolmadı. Aşağıdaki düğme hazırlığı tamamlar ve isteği gönderir.",
  "Setting up the test account…": "Test hesabı hazırlanıyor…",
  "No real money is involved. Try again in a few seconds; the test network is sometimes slow.":
    "Bu işlemde gerçek para yok. Birkaç saniye sonra tekrar deneyin; test ağı bazen yavaş olabilir.",
  "Merchant setup failed: {error}": "Resepsiyon hazırlanamadı: {error}",
  "The front desk is still loading. Try again in a moment.":
    "Resepsiyon hâlâ yükleniyor. Birazdan tekrar deneyin.",
  "The desk gets a Stellar testnet account, funded with test XLM, that can receive test USDC.":
    "Resepsiyon için, içinde test XLM olan ve test USDC alabilen bir Stellar testnet hesabı açılır.",
  "Its demo key lasts only for this tab. Closing the tab starts a new demo desk.":
    "Demo anahtarı yalnızca bu sekmede geçerlidir. Sekmeyi kapatırsanız yeni bir demo resepsiyon başlar.",
  "A front desk you opened in another tab stays in that tab.":
    "Başka bir sekmede açtığınız resepsiyon o sekmede kalır.",
  "Desk account": "Resepsiyon hesabı",
  "No holds yet. Your first request will appear here.":
    "Henüz ön provizyon yok. İlk isteğiniz burada görünecek.",
  "Enter the deposit and how long to hold it.": "Depozito tutarını ve süresini girin.",
  "The guest scans the QR and approves with Face ID or fingerprint. The money stays in their wallet.":
    "Misafir QR kodunu okutur, Face ID veya parmak iziyle onaylar. Para kendi cüzdanında kalır.",
  "At checkout, charge what was used, for example $140 of $200.":
    "Çıkışta kullanılan kadarını tahsil edin; örneğin 200 $ içinden 140 $.",
  "The rest is free again for the guest when you close the hold, or when it ends.":
    "Ön provizyonu kapattığınızda veya süresi dolduğunda misafir kalanı yeniden kullanabilir.",

  // New request
  "New hold request": "Yeni ön provizyon isteği",
  "Hotel Galata, front desk": "Hotel Galata resepsiyonu",
  "Room 204": "Oda 204",
  Merchant: "İşletme",
  "Amount ($, test USDC)": "Tutar ($, test USDC)",
  "The most you may charge at checkout.": "Çıkışta en fazla bu tutarı tahsil edebilirsiniz.",
  "Hold for": "Ön provizyon süresi",
  "1 hour (demo)": "1 saat (demo)",
  "1 night": "1 gece",
  "3 nights": "3 gece",
  "7 nights": "7 gece",
  "Choose how long to hold the money": "Ön provizyon süresini seçin",
  Reference: "Referans",
  "Room or booking number": "Oda veya rezervasyon numarası",
  "Name shown to the guest": "Misafirin göreceği ad",
  "Shown to the guest as": "Misafire görünen ad",
  "Enter an amount above 0": "0'dan büyük bir tutar girin",
  "Creating…": "Oluşturuluyor…",
  "Create hold request": "Ön provizyon isteği oluştur",
  "Nothing is held until the guest approves with Face ID, fingerprint or screen lock.":
    "Misafir Face ID, parmak izi veya ekran kilidiyle onaylamadan para bloke edilmez.",
  "Nothing was sent to the guest.": "Misafire bir şey gönderilmedi.",

  // The QR the guest scans
  "The guest approved": "Misafir onayladı",
  "Request closed": "İstek kapandı",
  "Guest scans this": "Misafire okutun",
  "New request": "Yeni istek",
  "Done##close": "Tamam",
  "After Done, this QR stays under Open holds: tap “Show QR” to bring it back.":
    "“Tamam” dedikten sonra QR kodu “Açık ön provizyonlar” altında durur. Yeniden açmak için “QR kodunu göster” düğmesine dokunun.",
  "Could not draw the QR code. Share the link instead.":
    "QR kodu oluşturulamadı. Bunun yerine bağlantıyı paylaşın.",
  "Show the QR code full screen": "QR kodunu tam ekran göster",
  "QR code for the hold request link": "Ön provizyon isteği bağlantısının QR kodu",
  "The QR works on the testnet build. Here it points at this computer, which a phone cannot open.":
    "QR kodu testnet sürümünde çalışır. Buradaki kod bu bilgisayara yönlendirir, telefonda açılmaz.",
  "The guest points the phone camera at it and approves with Face ID or fingerprint.":
    "Misafir telefon kamerasını koda tutar, Face ID veya parmak iziyle onaylar.",
  "No reference": "Referans yok",
  "Approved with a passkey. Charge it from Open holds.":
    "Geçiş anahtarıyla onaylandı. Tahsilatı “Açık ön provizyonlar” bölümünden yapın.",
  "Waiting for the guest to approve.": "Misafirin onayı bekleniyor.",
  "Hold request": "Ön provizyon isteği",
  "Send link": "Bağlantıyı gönder",
  "Full screen": "Tam ekran",
  "Hold request link": "Ön provizyon isteği bağlantısı",
  "Offline demo: the link opens only in this browser, where the request is kept.":
    "Çevrimdışı demo: istek bu tarayıcıda durduğu için bağlantı yalnızca burada açılır.",
  "The link carries the request itself (amount, desk address, end time). The guest opens it on any phone and approves with a passkey on Stellar testnet. The network never lets the desk take more than the guest approved.":
    "İsteğin bilgileri bağlantının içindedir: tutar, resepsiyon adresi, bitiş zamanı. Misafir bağlantıyı herhangi bir telefonda açar, Stellar testnet üzerinde geçiş anahtarıyla onaylar. Ağ, onaylanandan fazlasının tahsil edilmesine izin vermez.",
  "Exact amount: {amount} USDC (offline demo)": "Tam tutar: {amount} USDC (çevrimdışı demo)",
  "Exact amount: {amount} test USDC": "Tam tutar: {amount} test USDC",
  "Hold request QR code": "Ön provizyon isteği QR kodu",
  "{merchant} · {reference}. Scan with the phone camera.":
    "{merchant} · {reference}. Telefon kamerasıyla okutun.",
  "Open as guest on this device": "Bu cihazda misafir olarak aç",
  "(opens in a new tab)": "(yeni sekmede açılır)",

  // One hold
  "held##amount": "bloke",
  "requested##amount": "istendi",
  "· until <time>{end}</time>": "· bitiş: <time>{end}</time>",
  "· charged {charged} of {total}": "· {total} içinden {charged} tahsil edildi",
  "{time} left": "{time} kaldı",
  "{time} left to approve": "Onay için {time} kaldı",
  "Less than a minute": "1 dakikadan az",
  "{m} min": "{m} dk",
  "{h} h {m} min": "{h} sa {m} dk",
  "{h} h": "{h} sa",
  "1 day": "1 gün",
  "{d} days": "{d} gün",
  "Show QR": "QR kodunu göster",
  "Cancel request": "İsteği iptal et",
  "Release all": "Tümünü serbest bırak",
  Charge: "Tahsil et",
  "Charge the final bill": "Kesin tutarı tahsil edin",
  "Amount to charge ($, test USDC)": "Tahsil edilecek tutar ($, test USDC)",
  "Use the full {amount} left": "Kalanın tamamını yaz: {amount}",
  Max: "Tümü",
  "More than the {amount} left. The network will refuse it.":
    "Kalan tutar {amount}. Fazlasını ağ reddeder.",
  "{amount} left to charge": "Tahsil edilebilir tutar: {amount}",
  "Release the rest": "Kalanı serbest bırak",
  "Try anyway (will be refused)": "Yine de dene (reddedilecek)",
  "You can charge once the guest’s approval is checked.":
    "Misafirin onayı doğrulanınca tahsil edebilirsiniz.",
  "That is more than the {left} left. The network will refuse it and nothing will move.":
    "Bu tutar kalandan fazla (kalan: {left}). Ağ bunu reddeder, para hareketi olmaz.",
  "The network said no. Nothing moved.": "Ağ izin vermedi. Para hareketi olmadı.",
  "Left to charge {amount}": "Kalan: {amount}",
  "Tried {amount}": "Denenen: {amount}",
  "Only {amount} of the approved hold is left to charge. The network itself refuses anything above it, not just this page.":
    "Bu ön provizyondan en fazla {amount} tahsil edebilirsiniz. Fazlasını yalnızca bu sayfa değil, ağın kendisi de reddeder.",
  "Approved by the guest: the money is held for you.":
    "Misafir onayladı: tutar sizin için bloke edildi.",
  "Checking the guest’s approval…": "Misafirin onayı doğrulanıyor…",
  "Not verified: {reason} Do not hand over goods against this hold.":
    "Doğrulanamadı: {reason} Bu ön provizyona güvenerek hizmet veya ürün vermeyin.",
  "Mock: nothing is on chain, so nothing is verified":
    "Demo: zincir üzerinde işlem yok, bu yüzden doğrulama da yok",
  "Not verified on chain (mock backend).": "Zincir üzerinde doğrulanmadı (çevrimdışı demo).",
  "{name} is approved by the guest. You can charge it now.":
    "{name}: misafir onayladı. Artık tahsil edebilirsiniz.",
  "The hold": "Ön provizyon",
  "Closed {date}": "Kapanış: {date}",
  "Exact amount": "Tam tutar",
  "{amount} USDC (offline demo)": "{amount} USDC (çevrimdışı demo)",
  "{amount} test USDC on Stellar testnet": "{amount} test USDC, Stellar testnet (test ağı)",
  ", {amount} charged": ", {amount} tahsil edildi",
  "Checked on chain": "Zincir üzerinde doğrulandı",
  "Arrha wallet, guard on, hold only for this desk":
    "Arrha cüzdanı, koruma açık, ön provizyon yalnızca bu resepsiyon için",
  "Hold rule": "Ön provizyon kuralı",
  "Valid until ledger": "Geçerli olduğu son defter (ledger)",
  Expires: "Bitiş",
  Transactions: "İşlemler",

  // How a hold ended
  "Charged {charged} · released {released}":
    "{charged} tahsil edildi · {released} serbest bırakıldı",
  "Charged {amount}": "{amount} tahsil edildi",
  "Released {amount} to the guest": "{amount} misafir için serbest bırakıldı",
  "Released to the guest": "Misafir için serbest bırakıldı",
  "Expired · charged {charged}, {released} back to the guest":
    "Süresi doldu · {charged} tahsil edildi, {released} misafir için yeniden kullanılabilir",
  "Expired · {amount} back to the guest":
    "Süresi doldu · {amount} misafir için yeniden kullanılabilir",
  "Declined by the guest · nothing was held": "Misafir reddetti · para bloke edilmedi",
  "Cancelled before the guest approved · nothing was held":
    "Misafir onaylamadan iptal edildi · para bloke edilmedi",
  "Waiting for the guest to approve {amount}": "Misafirin onayı bekleniyor: {amount}",
  "Charged {charged} · {held} still held": "{charged} tahsil edildi · {held} hâlâ bloke",
  "{amount} held": "{amount} bloke",
  "Guest approved {amount}": "Misafir {amount} için onay verdi",
  "Guest approved": "Misafir onay verdi",

  // When a money action fails
  "The desk key is still loading. Try again in a moment.":
    "Resepsiyon anahtarı hâlâ yükleniyor. Birazdan tekrar deneyin.",
  "Nothing moved.": "Para hareketi olmadı.",
  "The desk could not check whether anything moved; this row updates within 15 s.":
    "Para hareketi olup olmadığı kontrol edilemedi; bu satır 15 saniye içinde güncellenir.",
  "{amount} was charged before it stopped.": "İşlem durmadan önce {amount} tahsil edildi.",
  "Fix it and try again.": "Düzeltip tekrar deneyin.",
  "This hold changed since this page last showed it, so nothing new was sent. Look at it again.":
    "Bu ön provizyon, sayfa son gösterdiğinden beri değişti. Yeni bir şey gönderilmedi, tekrar bakın.",
  "The request was not cancelled.": "İstek iptal edilmedi.",
  "The network shows no hold for it. If the guest approves at this very moment, the hold still shows up here and you can release it.":
    "Ağda bu isteğe ait ön provizyon yok. Misafir tam şu anda onaylarsa ön provizyon yine burada görünür, serbest bırakabilirsiniz.",
  "The guest approved this request on their device a moment ago.":
    "Misafir bu isteği az önce kendi cihazında onayladı.",
  "The hold is now live; nothing has been charged.":
    "Ön provizyon şu an açık; henüz tahsilat yapılmadı.",
  "Find it in Open holds and release it if it is not needed.":
    "Gerekmiyorsa “Açık ön provizyonlar” bölümünden serbest bırakın.",
  "Try again in a moment.": "Birazdan tekrar deneyin.",
  "The network refused it: {error}": "Ağ reddetti: {error}",
  "Enter an amount up to what is left on the hold.": "En fazla, kalan tutarı girin.",
  "This hold has expired, so it can no longer be charged.":
    "Bu ön provizyonun süresi doldu, artık tahsilat yapılamaz.",
  "The guest's funds are free again. Ask for a new hold if you still need one.":
    "Misafir parasını yeniden kullanabilir. Hâlâ gerekiyorsa yeni bir ön provizyon isteyin.",
  "Sent, but not confirmed yet.": "Gönderildi ama ağ henüz doğrulamadı.",
  "The answer was lost on the way, so it may have been sent.":
    "Yanıt yolda kayboldu, işlem gönderilmiş olabilir.",
  "The test network has not confirmed the release yet.":
    "Test ağı serbest bırakmayı henüz doğrulamadı.",
  "You can release it again now. That is safe: the rest can only go back once.":
    "Şimdi yeniden serbest bırakabilirsiniz. Bu güvenlidir: kalan tutar yalnızca bir kez geri döner.",
  "A release never charges the guest.": "Serbest bırakmak misafirden para çekmez.",
  "The rest is on its way back to the guest.": "Kalan tutar misafire geri dönüyor.",
  "It may still land within a minute.": "İşlem bir dakika içinde yine de tamamlanabilir.",
  "Wait for this row to update before you try again.":
    "Tekrar denemeden önce bu satırın güncellenmesini bekleyin.",
  "The test network did not answer.": "Test ağı yanıt vermedi.",
  "Try again in a few seconds.": "Birkaç saniye sonra tekrar deneyin.",
  "Do not hand over goods against this hold. Ask the guest for a new one.":
    "Bu ön provizyona güvenerek hizmet veya ürün vermeyin. Misafirden yeni bir onay isteyin.",
  "Try again. If it keeps failing, reload the page.":
    "Tekrar deneyin. Yine olmazsa sayfayı yenileyin.",

  // Settlement
  "Arrha: settlement": "Arrha: hesaba aktarım",
  Settlement: "Hesaba aktarım",
  "Move what the desk charged to the hotel’s Fystack wallet. Guest money is never touched here.":
    "Tahsil ettiğiniz tutarı otelin Fystack cüzdanına aktarın. Burada misafirin parasına asla dokunulmaz.",
  "Settlement with Fystack is off in this build (docs/fystack.md).":
    "Fystack ile hesaba aktarım bu sürümde kapalı (docs/fystack.md).",
  "Checking this desk…": "Resepsiyon kontrol ediliyor…",
  "Set up the front desk in this tab first, then come back here.":
    "Önce bu sekmede resepsiyonu hazırlayın, sonra buraya dönün.",
  "Go to the front desk": "Resepsiyona git",
  "Settlement wallet (Fystack)": "Aktarım cüzdanı (Fystack)",
  "Mock: no Fystack account": "Demo: Fystack hesabı yok",
  "Reading the Fystack wallet…": "Fystack cüzdanı okunuyor…",
  "Fystack wallet unavailable: {error}": "Fystack cüzdanına ulaşılamıyor: {error}",
  "Captures land in this desk’s account. Send them on to the merchant’s Fystack custody wallet (Fystack sandbox, Stellar testnet). The desk key signs a plain USDC payment from the desk’s own balance; guest funds are never touched.":
    "Tahsilatlar önce resepsiyonun hesabına geçer. Buradan işletmenin Fystack saklama cüzdanına aktarırsınız (Fystack deneme ortamı, Stellar testnet). Bu, resepsiyonun kendi bakiyesinden yapılan sıradan bir USDC ödemesidir; resepsiyon anahtarıyla imzalanır. Misafirin parasına asla dokunulmaz.",
  "Captures land in this desk’s account. Send them on to the merchant’s Fystack custody wallet. The desk key signs a plain USDC payment from the desk’s own balance; guest funds are never touched.":
    "Tahsilatlar önce resepsiyonun hesabına geçer. Buradan işletmenin Fystack saklama cüzdanına aktarırsınız. Bu, resepsiyonun kendi bakiyesinden yapılan sıradan bir USDC ödemesidir; resepsiyon anahtarıyla imzalanır. Misafirin parasına asla dokunulmaz.",
  "Fystack deposit address": "Fystack para yatırma adresi",
  "Fystack address": "Fystack adresi",
  "Memo {memo}": "Memo: {memo}",
  "The offline demo cannot send to a real Fystack wallet.":
    "Çevrimdışı demo gerçek bir Fystack cüzdanına gönderemez.",
  "This server runs Fystack in mock mode; sending from testnet is off.":
    "Bu sunucuda Fystack demo modunda; testnet üzerinden gönderim kapalı.",
  "The Fystack wallet has no USDC trustline yet. Opt in to USDC for it in the Fystack sandbox, then reload.":
    "Fystack cüzdanı henüz USDC kabul etmiyor (trustline yok). Fystack deneme ortamında bu cüzdan için USDC'yi açın, sonra sayfayı yenileyin.",
  "The Fystack wallet accepts USDC.": "Fystack cüzdanı USDC kabul ediyor.",
  "Desk balance {amount} USDC": "Resepsiyon bakiyesi: {amount} USDC",
  "Amount to settle (USDC)": "Aktarılacak tutar (USDC)",
  "Sending…": "Gönderiliyor…",
  "Send to Fystack wallet": "Fystack cüzdanına gönder",
  "I checked this desk’s recent payments to the Fystack wallet. If one is still unconfirmed, a new payment may pay twice.":
    "Resepsiyonun Fystack cüzdanına yaptığı son ödemeleri kontrol ettim. Sonuçlanmamış bir ödeme varsa yeni ödemeyle para iki kez gidebilir.",
  "Keep it aside and start a new list": "Kaydı sakla, yeni liste başlat",
  "Waiting for the network on the last payment; sending again is off until it resolves.":
    "Son ödeme için ağın yanıtı bekleniyor; sonuçlanana kadar yeni gönderim kapalı.",
  "The payment of {amount} USDC may have landed: the network no longer shows its outcome. Sending again is off, so it is not paid twice.":
    "{amount} USDC ödemesi yerine ulaşmış olabilir: ağ artık sonucunu göstermiyor. İki kez ödenmesin diye yeni gönderim kapalı.",
  "mock tx {hash}": "demo işlemi {hash}",
  "Checking…": "Kontrol ediliyor…",
  "Check again": "Yeniden kontrol et",
  "I checked this transaction and it did not land. If it did, a new payment pays the Fystack wallet twice.":
    "Bu işlemi kontrol ettim, ödeme ulaşmamış. Ulaştıysa yeni ödemeyle Fystack cüzdanına iki kez ödeme yapılır.",
  "Allow a new payment": "Yeni ödemeye izin ver",
  "Settlements to Fystack": "Fystack'e yapılan aktarımlar",
  "Status unknown; checking the network": "Durumu belirsiz; ağ kontrol ediliyor",
  "Not sent: no USDC moved": "Gönderilmedi: para hareketi olmadı",
  "Outcome unknown; you allowed a new payment": "Sonucu belirsiz; yeni ödemeye izin verdiniz",
  "Outcome unknown; it may have landed": "Sonucu belirsiz; ulaşmış olabilir",
  "Received in Fystack wallet": "Fystack cüzdanına ulaştı",
  "Sent; waiting for Fystack to confirm": "Gönderildi; Fystack'in doğrulaması bekleniyor",
  "Sent; Fystack has not confirmed it": "Gönderildi; Fystack henüz doğrulamadı",
  "The payment failed on chain; no USDC moved.":
    "Ödeme zincir üzerinde başarısız oldu. Para hareketi olmadı.",
  "The payment was not included in time; no USDC moved. You can send again.":
    "Ödeme zamanında işlenmedi. Para hareketi olmadı. Yeniden gönderebilirsiniz.",
  "Status unknown (the network's answer was lost): the payment may still land. The desk keeps checking it; sending again is off until it resolves.":
    "Durumu belirsiz (ağın yanıtı alınamadı): ödeme hâlâ yerine ulaşabilir. Kontrol sürüyor; sonuçlanana kadar yeni gönderim kapalı.",
  "Status unknown: the payment may still land. The desk keeps checking it; sending again is off until it resolves.":
    "Durumu belirsiz: ödeme hâlâ yerine ulaşabilir. Kontrol sürüyor; sonuçlanana kadar yeni gönderim kapalı.",
  "The network no longer shows whether the payment landed. It may have; sending again is off until it is checked.":
    "Ağ, ödemenin ulaşıp ulaşmadığını artık göstermiyor. Ulaşmış olabilir; kontrol edilene kadar yeni gönderim kapalı.",
  "Status unknown: {error}": "Durumu belirsiz: {error}",
  "Nothing was sent.": "Hiçbir ödeme gönderilmedi.",
  "The desk holds {amount} USDC; enter that or less.":
    "Resepsiyon bakiyesi {amount} USDC; en fazla bu tutarı girin.",
  "The network refused the payment. Nothing was sent.":
    "Ağ ödemeyi reddetti. Hiçbir ödeme gönderilmedi.",
  "An earlier payment from this desk may have landed (its outcome is unknown). Check it below before sending again. Nothing was sent.":
    "Resepsiyonun önceki bir ödemesi ulaşmış olabilir (sonucu belirsiz). Yeniden göndermeden önce aşağıdan kontrol edin. Yeni ödeme gönderilmedi.",
  "Another payment from this desk is still unconfirmed (maybe from another tab). Wait for it to resolve before sending again.":
    "Resepsiyonun başka bir ödemesi henüz sonuçlanmadı (başka bir sekmeden olabilir). Yeniden göndermeden önce sonuçlanmasını bekleyin.",
  "Still no proof either way. Check the transaction link; if it did not land, you can allow a new payment below.":
    "Ödemenin ulaşıp ulaşmadığı hâlâ belli değil. İşlem bağlantısını kontrol edin; ulaşmadıysa aşağıdan yeni ödemeye izin verebilirsiniz.",
  "Could not check the payment: {error}": "Ödeme kontrol edilemedi: {error}",
  'The unreadable record is kept under "{key}". A new list was started.':
    'Okunamayan kayıt "{key}" adıyla saklandı. Yeni bir liste başlatıldı.',
  "This browser's storage is not available, so the desk could not find an unconfirmed payment after a reload. Sending is off; allow site storage and reload.":
    "Bu tarayıcının depolaması kullanılamıyor; bu yüzden sayfa yenilenirse sonuçlanmamış bir ödeme bulunamaz. Gönderim kapalı; site verilerine izin verip sayfayı yenileyin.",
  'This desk\'s record of sent settlements could not be read, so an unconfirmed payment in it might be missed. Sending is off. Its contents are kept under "{key}".':
    'Resepsiyonun aktarım kaydı okunamadı; içinde sonuçlanmamış bir ödeme gözden kaçabilir. Gönderim kapalı. Kaydın içeriği "{key}" adıyla saklanıyor.',
  "The record changed meanwhile; reload.": "Kayıt bu arada değişti; sayfayı yenileyin.",
  "Another tab of this desk is sending; try again in a moment.":
    "Resepsiyonun başka bir sekmesi şu an gönderim yapıyor; birazdan tekrar deneyin.",
  "The server answered {status}": "Sunucu hata verdi ({status}).",
  "The Fystack wallet could not be read. Try again shortly.":
    "Fystack cüzdanı okunamadı. Birazdan tekrar deneyin.",
  "Too many requests": "Çok fazla istek geldi. Birazdan tekrar deneyin.",
};

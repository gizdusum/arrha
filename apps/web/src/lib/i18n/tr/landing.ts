import type { Dictionary } from "../translate.ts";

export const landing: Dictionary = {
  // The slogan and the site's description (lib/slogan.ts, the root layout).
  "Secure the promise, not the money.": "Parayı değil, sözü güvenceye alın.",
  "Arrha - Secure the promise, not the money.": "Arrha - Parayı değil, sözü güvenceye alın.",
  "Approve a limit once. Pay only for what you use.":
    "Limiti bir kez onaylayın. Yalnızca kullandığınız kadar ödeyin.",
  "Secure the promise, not the money. Approve a limit once. Pay only for what you use. Card-style holds in USDC. Built on Stellar. Testnet only.":
    "Parayı değil, sözü güvenceye alın. Limiti bir kez onaylayın. Yalnızca kullandığınız kadar ödeyin. Test USDC ile kart tarzı ön provizyon demosu. Stellar üzerinde geliştirildi. Yalnızca test ağında çalışır.",

  // The landing page.
  "Testnet prototype. Built on Stellar. Not audited.":
    "Test ağında çalışan bir prototip. Stellar üzerinde geliştirildi. Bağımsız denetimi yapılmadı.",
  "Mock backend: holds and balances are not on chain":
    "Çevrimdışı demo: ön provizyonlar ve bakiyeler zincir üzerinde değil",
  "This build runs the mock backend: holds are simulated in your browser. The newest hold in the night above is a real testnet record.":
    "Bu sürüm çevrimdışı bir demo: ön provizyonlar yalnızca tarayıcınızda canlandırılır. Yukarıdaki gecede görünen son ön provizyon ise gerçek bir test ağı kaydı.",

  // One night with Arri.
  "One night with Arri": "Arri ile bir gece",
  "Check-in": "Giriş",
  "The promise": "Söz",
  "The limit": "Limit",
  "The guard": "Koruma",
  "The record": "Kayıt",
  "The final amount": "Son tutar",
  "It starts with a promise.": "Her şey bir sözle başlar.",
  "A stay, a rental, a charge, a basket: the final amount comes later.":
    "Konaklama, kiralama, şarj, market sepeti: son tutar sonradan belli olur.",
  "Secure the promise.": "Sözü güvenceye alın.",
  "You approve a limit. The money stays in your own wallet.":
    "Bir limit onaylarsınız. Para kendi cüzdanınızda kalır.",
  "test USDC, still in your wallet": "test USDC, hâlâ cüzdanınızda",
  "200 promised. 201 refused.": "Söz 200 ise 201 geçmez.",
  "The contract itself checks every charge.": "Her tahsilatı sözleşmenin kendisi denetler.",
  "{n} refused": "{n} reddedildi",
  "How the contract refuses it": "Sözleşme bunu nasıl reddediyor",
  "Every promise is on record.": "Her söz kayıt altında.",
  "Each one is a public testnet record that anyone can open.":
    "Her biri, test ağında herkesin açabileceği bir kayıttır.",
  "Newest hold: {amount} test USDC": "Son ön provizyon: {amount} test USDC",
  "Open the public ledger": "Herkese açık kayıtları görün",
  "Morning. Pay only for what you used.": "Sabah oldu. Yalnızca kullandığınızı ödeyin.",
  "The merchant takes the real amount. The rest is free again.":
    "İşletme gerçek tutarı alır. Kalanı yeniden serbesttir.",
  charged: "tahsil edildi",
  "The working demo is a hotel stay. The other uses on this page are examples.":
    "Çalışan demo bir otel konaklamasıdır. Bu sayfadaki diğer kullanımlar örnektir.",
  "free again": "yeniden serbest",
  "{name} contract": "{name} sözleşmesi",
  "Apply for the beta.": "Betaya başvurun.",
  "Arrha is in a closed beta: only people with a beta code can use it. It runs on Stellar testnet, with test USDC.":
    "Arrha kapalı betada: yalnızca beta kodu olanlar kullanabilir. Stellar test ağında, test USDC ile çalışır.",

  // The scroll story.
  "Held.": "Bloke.",
  "140.": "140",
  "No.": "Olmaz.",
  "Free.": "Serbest.",
  "A passkey is all it takes.": "Bir geçiş anahtarı yeter.",
  "A stay, 3 nights": "Konaklama, 3 gece",
  "A rental, 2 days": "Araç kiralama, 2 gün",
  "A charging session": "Araç şarjı",
  "A basket sold by weight": "Tartıyla alışveriş",
  "Known at the end": "Tutar sonunda belli olur",
  "Your wallet": "Cüzdanınız",
  "The merchant asks for a limit": "İşletme limit istiyor",
  "Up to 200 USDC": "En fazla 200 USDC",
  Held: "Bloke",
  Free: "Kullanılabilir",
  Refused: "Reddedildi",
  "Some bills are only known at the end.": "Bazı hesaplar ancak sonunda belli olur.",
  "Approve a limit once, with Face ID. The money stays in your wallet.":
    "Limiti Face ID ile bir kez onaylayın. Para cüzdanınızda kalır.",
  "At the end, the merchant takes only the real amount.":
    "Sonunda işletme yalnızca gerçek tutarı tahsil eder.",
  "201 of 200? The contract refuses it.": "200 yerine 201 mi? Sözleşme reddeder.",
  "The rest frees itself.": "Kalanı kendiliğinden serbest kalır.",
  "Real transactions on Stellar testnet.": "Stellar test ağında gerçek işlemler.",
  "Passkey signature": "Geçiş anahtarıyla imza",
  "Your phone is the wallet": "Cüzdanınız telefonunuzda",
  "No app, no seed phrase": "Uygulama yok, kurtarma kelimesi yok",
  "Soroban rule on your wallet": "Cüzdanınızda bir Soroban kuralı",
  "Only this merchant": "Yalnızca bu işletme",
  "Until a set ledger, about 5 s each": "Belirli bir ledger'a kadar (~5 sn'de bir)",
  "Merchant signs the capture": "Tahsilatı işletme imzalar",
  "USDC on Stellar": "Stellar üzerinde USDC",
  "Settles in seconds": "Saniyeler içinde kesinleşir",
  "OverCapture: 201 > 200": "OverCapture: 201 > 200",
  "Checked by the contract, every call": "Sözleşme her çağrıyı denetler",
  "Released by the merchant": "İşletme serbest bırakır",
  "Or by itself at expiry": "Ya da süre dolunca kendiliğinden",
  "Fees paid by a sponsor": "İşlem ücretini Arrha karşılar",
  "Testnet only, not audited": "Yalnızca test ağı, denetlenmedi",
  "Arrha. Secure the promise, not the money. Approve a limit once. Pay only for what you use. A passkey is all it takes: no wallet app to install.":
    "Arrha. Parayı değil, sözü güvenceye alın. Limiti bir kez onaylayın. Yalnızca kullandığınız kadar ödeyin. Bir geçiş anahtarı yeter: cüzdan uygulaması kurmak gerekmez.",
  "Some bills are only known at the end: a stay, a rental, a charging session, a basket sold by weight.":
    "Bazı hesaplar ancak sonunda belli olur: konaklama, araç kiralama, araç şarjı, tartıyla alışveriş.",
  "The customer approves a limit of 200 of their 500 USDC for one merchant once, with Face ID. The passkey signs on Stellar: no app, no seed phrase. The 200 stays in the customer's own wallet, held by a Soroban rule on that wallet that only this merchant can capture through, until a set ledger (one closes about every 5 seconds).":
    "Müşterinin 500 USDC'si var. Bir işletme için 200 USDC'lik bir limiti Face ID ile bir kez onaylar. İşlemi Stellar üzerinde geçiş anahtarı imzalar: uygulama da kurtarma kelimeleri de gerekmez. 200 USDC müşterinin kendi cüzdanında kalır, cüzdandaki bir Soroban kuralıyla bloke edilir. Bu tutardan yalnızca bu işletme tahsilat yapabilir, o da belirli bir ledger'a (ağın yaklaşık 5 saniyede bir kapanan kaydına) kadar.",
  "At the end the merchant takes the real amount: 140 of the 200, in USDC on Stellar, settled in seconds. Only that moves.":
    "Sonunda işletme gerçek tutarı tahsil eder: 200 USDC'nin 140'ını. İşlem Stellar üzerinde saniyeler içinde kesinleşir. Cüzdandan yalnızca bu tutar çıkar.",
  "A try at 61 more, 201 of the 200, is refused by the contract on the network itself.":
    "İşletme 61 USDC daha isterse toplam 201 olur ve 200 sınırı aşılır. Bunu ağdaki sözleşme engeller.",
  "The rest frees itself: the merchant releases the last 60, or at the latest the hold expires.":
    "Kalanı serbest kalır: son 60 USDC'yi işletme serbest bırakır; bırakmazsa süre dolunca kendiliğinden serbest kalır.",
  "This runs as real transactions on Stellar testnet, with fees paid by a sponsor. Testnet only, not audited.":
    "Bunlar Stellar test ağında yapılan gerçek işlemlerdir; işlem ücretini Arrha karşılar. Yalnızca test ağında çalışır, bağımsız denetimi yapılmadı.",

  // The guided demo's bar (components/story, lib/story).
  "You are the front desk": "Resepsiyon sizsiniz",
  "You are the guest": "Misafir sizsiniz",
  "Step {step} of 4": "Adım {step}/4",
  "Ask for a hold": "Ön provizyon isteyin",
  "Approve it": "Onaylayın",
  "Charge the stay": "Konaklamayı tahsil edin",
  "See what came back": "Neyin serbest kaldığını görün",

  // Arri's phone and props.
  "Choose a role": "Rolünüzü seçin",
  "Front desk": "Resepsiyon",
  Desk: "Otel",
  Guest: "Misafir",
  Approve: "Onayla",
  "200 USDC": "200 USDC",
  "140 USDC": "140 USDC",
  "60 USDC": "60 USDC",
  "On hold": "Bloke",
  Released: "Serbest bırakıldı",
  "Who are you?": "Siz kimsiniz?",
  "until 22 Dec": "22 Aralık'a dek",
  "Held 200.00": "Bloke 200,00",
  "still yours": "hâlâ sizin",
  "+60.00 free": "+60,00 serbest",
  "140 to hotel": "140 otele",
  "capture 140.00": "tahsilat 140,00",
  "ledger 512 044": "ledger 512 044",

  // Use cases.
  "A hotel stay": "Otelde konaklama",
  "Held at check-in for the room and extras; captured at checkout.":
    "Girişte oda ve ekstralar için bloke edilir, çıkışta tahsil edilir.",
  "An EV charging session": "Elektrikli araç şarjı",
  "A cap before the cable locks; the session's real kWh after.":
    "Kablo kilitlenmeden önce bir üst sınır, şarj bitince gerçek kWh tutarı.",
  "An AI agent's budget": "Yapay zekâ ajanının bütçesi",
  "A ceiling for one job; the agent's merchant takes only what the job used.":
    "Tek bir iş için üst sınır. İşletme yalnızca o iş için kullanılanı tahsil eder.",
  "An order sold by weight": "Tartıyla satılan ürünler",
  "Held at the order; captured when the goods are weighed and packed.":
    "Sipariş verilirken bloke edilir, ürün tartılıp paketlenince tahsil edilir.",
  "Charged##label": "Tahsilat",
  Freed: "Serbest",

  // The hold slider.
  "Hotel Galata asks to hold 200 USDC until Mon 12:00":
    "Hotel Galata, Pzt 12:00'ye kadar 200 USDC ön provizyon istedi",
  "Guest approves with a passkey: 200 held": "Misafir geçiş anahtarıyla onayladı: 200 USDC bloke",
  "Front desk captures 140": "Resepsiyon 140 USDC tahsil etti",
  "61 more refused by the network: 201 of 200":
    "Ağ, 61 USDC daha alınmasını reddetti: toplam 201, sınır 200",
  "Front desk releases the other 60": "Resepsiyon kalan 60 USDC'yi serbest bıraktı",
  "The hold's time is over: nothing more can be taken":
    "Ön provizyonun süresi doldu: artık tahsilat yapılamaz",
  Request: "İste",
  "Capture 140": "140 tahsil et",
  "201 of 200 refused": "201 reddedilir",
  "Release 60": "60 serbest bırak",
  "Hold ends": "Süre dolar",
  Fri: "Cum",
  Sat: "Cmt",
  Sun: "Paz",
  Mon: "Pzt",
  "{clock}: the hotel asked for a hold. Nothing is reserved until the guest approves.":
    "{clock}: otel ön provizyon istedi. Misafir onaylamadan hiçbir tutar bloke edilmez.",
  "{clock}: 200 is held in the guest's own wallet for Hotel Galata.":
    "{clock}: Hotel Galata için 200 USDC misafirin kendi cüzdanında bloke.",
  "{clock}: the hotel captured 140. 61 more, 201 of the 200, was refused by the network. The other 60 is still held.":
    "{clock}: otel 140 USDC tahsil etti. 61 daha istedi; toplam 201 olacağı için ağ reddetti. Kalan 60 USDC hâlâ bloke.",
  "{clock}: the hotel captured 140. The other 60 is still held.":
    "{clock}: otel 140 USDC tahsil etti. Kalan 60 USDC hâlâ bloke.",
  "{clock}: the hold is over. The guest paid 140 and kept the rest.":
    "{clock}: ön provizyon sona erdi. Misafir 140 USDC ödedi, kalanı kendisinde.",
  "{clock}: 60 is free again. The guest paid 140, exactly what the stay cost.":
    "{clock}: 60 USDC yeniden kullanılabilir. Misafir yalnızca konaklamanın tutarını, 140 USDC'yi ödedi.",
  "Request##noun": "İstek",
  Captured: "Tahsil edildi",
  Ended: "Sona erdi",
  "Time in the stay": "Konaklama zamanı",
  "Jump to a moment": "Bir ana gidin",
  "Guest wallet": "Misafir cüzdanı",
  "The held money never leaves this wallet until it is captured.":
    "Bloke edilen para, tahsil edilene kadar bu cüzdandan çıkmaz.",
  Received: "Tahsil edilen",
  "Can still take": "Tahsil edebileceği",
  "On chain, so far": "Şu ana kadar zincir üzerinde",
  "An illustration with made-up ids. Real holds are in the ledger below.":
    "Bu bir canlandırmadır, işlem numaraları uydurmadır. Gerçek ön provizyonlar Defter sayfasında.",

  // Examples table.
  "Hotel stay": "Otelde konaklama",
  "check-in to checkout": "girişten çıkışa",
  "Car rental": "Araç kiralama",
  "deposit, then fuel and kilometres": "önce depozito, sonra yakıt ve kilometre",
  "Fuel pump": "Akaryakıt pompası",
  "pre-authorised, then filled": "önce ön provizyon, sonra dolum",
  "EV charging": "Elektrikli araç şarjı",
  "a cap, then the session": "önce üst sınır, sonra şarj",
  "AI agent budget": "Yapay zekâ ajanının bütçesi",
  "a cap, then what the job used": "önce üst sınır, sonra işin harcadığı",
  "The same payments with a hold: reserved, charged, and never left the wallet":
    "Aynı ödemeler ön provizyonla: ayrılan, tahsil edilen ve cüzdandan hiç çıkmayan tutar",
  Example: "Örnek",
  Reserved: "Ayrılan",
  "Never left the wallet": "Cüzdandan hiç çıkmayan",

  // How it works, in three steps.
  "Screen from the guest wallet": "Misafir cüzdanı ekranı",
  "Hotel Galata, front desk": "Hotel Galata resepsiyonu",
  "asks you to hold": "sizden ön provizyon istiyor",
  "Approve hold": "Ön provizyonu onayla",
  "Face ID, Touch ID or your device PIN confirms it.":
    "Face ID, Touch ID veya cihazınızın PIN'iyle onaylanır.",
  "Screen from the front desk": "Resepsiyon ekranı",
  "Room 204": "Oda 204",
  "Capture amount (USDC)": "Tahsil edilecek tutar (USDC)",
  "{amount} left to capture": "Tahsil edilebilecek kalan tutar: {amount}",
  Capture: "Tahsil et",
  Authorize: "Onayla",
  "200 held": "200 bloke",
  "The customer approves a hold with a passkey. The money stays in their own wallet, reserved for this merchant, up to this amount, until this time.":
    "Misafir ön provizyonu geçiş anahtarıyla onaylar. Para kendi cüzdanında kalır; onayladığı tutar, belirlenen saate kadar yalnızca bu işletme için ayrılır.",
  "140 captured": "140 tahsil edildi",
  "When the final amount is known, the merchant captures it. Once or in parts, never more than approved, never after the hold ends.":
    "Kesin tutar belli olunca işletme tek seferde ya da parça parça tahsil eder. Onaylanan tutar aşılamaz, süre dolduktan sonra tahsilat yapılamaz.",
  Release: "Serbest bırak",
  "60 released": "60 serbest",
  "The merchant releases the rest, in the same step or later. If nobody acts, the hold expires and the rest is free again.":
    "İşletme kalanı aynı adımda ya da daha sonra serbest bırakır. Kimse bir şey yapmazsa süre dolar ve kalan yeniden kullanılabilir.",

  // The rules the contract enforces.
  "{amount} USDC would reach into held funds.": "{amount} USDC, kullanılabilir bakiyenizi aşıyor.",
  "a passkey wallet with the guard": "korumalı, geçiş anahtarlı cüzdan",
  "a hold, at most 31 days": "ön provizyon, en fazla 31 gün",
  "through the hold rule": "ön provizyon kuralı üzerinden",
  "any other contract": "başka bir sözleşme",
  "fee above the ceiling": "tavanı aşan ücret",
  "too many requests": "çok fazla istek",
  "The fee sponsor's allowlist": "İşlem ücreti kuralları",
  signs: "imzalar",
  refuses: "reddeder",
  "Never more than approved.": "Onaylanandan fazlası alınamaz.",
  "The hold rule caps every capture at the approved amount. The desk warns first; a call sent anyway is refused by the contract.":
    "Ön provizyon kuralı her tahsilatı onaylanan tutarla sınırlar. Önce resepsiyon ekranı uyarır; işlem yine de gönderilirse sözleşme reddeder.",
  "More than the 200.00 left. The network will refuse it.":
    "Kalan 200,00 USDC'den fazla. Ağ bunu reddeder.",
  "Nothing after the end.": "Süre dolunca tahsilat yok.",
  "Every hold has an end time on chain. After it, no capture goes through and the money is free without anyone acting.":
    "Her ön provizyonun bitiş zamanı zincir üzerinde yazılıdır. Süre dolunca tahsilat yapılamaz ve para, kimsenin bir şey yapması gerekmeden serbest kalır.",
  "Held money stays put.": "Bloke para yerinde durur.",
  "A guard on the wallet refuses any spend that would dip into held funds, even one the payer signs. The payer cannot remove an active hold either.":
    "Cüzdandaki koruma, bloke paradan yapılacak her harcamayı reddeder; ödeyen imzalamış olsa bile. Ödeyen, süren bir ön provizyonu da kaldıramaz.",
  "Only the payer's passkey opens a hold.":
    "Ön provizyonu yalnızca ödeyenin geçiş anahtarı başlatır.",
  "No hold exists until the payer signs it on their own device. There are no automatic payments and no stored card to charge.":
    "Ödeyen kendi cihazında imzalamadan ön provizyon oluşmaz. Otomatik ödeme de para çekilecek kayıtlı kart da yoktur.",
  "The fee sponsor signs only Arrha calls.":
    "Arrha yalnızca izin verilen işlemlerin ücretini öder.",
  "Network fees on testnet are paid by a sponsor that is fail-closed: an allowlist of exact calls, a fee ceiling per action, a daily budget and rate limits.":
    "Test ağındaki işlem ücretlerini Arrha karşılar. Hangi çağrıları imzalayacağı tek tek bellidir, tanımadığı her şeyi reddeder. İşlem başına ücret tavanı, günlük bütçe ve istek sınırı vardır.",

  // Developers.
  "Example: verify, capture and release": "Örnek: doğrulama, tahsilat ve serbest bırakma",
  "<b>Verify before you trust.</b> <code>verifyHold</code> checks the wallet came from the Arrha factory, the guard is in place and the hold names you, this token and enough time left. Any doubt is a no.":
    "<b>Güvenmeden önce doğrulayın.</b> <code>verifyHold</code> şunları kontrol eder: cüzdanı Arrha'nın kurulum sözleşmesi (factory) kurmuş, koruma yerinde, ön provizyon size ve bu token'a ait, yeterli süre var. En küçük şüphede yanıt hayırdır.",
  "<b>Unsigned calls out, as base64 XDR.</b> You sign capture and release with your own key, through the hold rule and nothing else.":
    "<b>İmzasız çağrılar, base64 XDR olarak.</b> Tahsilatı ve serbest bırakmayı kendi anahtarınızla, yalnızca ön provizyon kuralı üzerinden imzalarsınız.",
  "<b>TypeScript, in the repository.</b> <code>packages/sdk</code>, with a quickstart that CI compiles. Not on npm yet. Testnet only.":
    "<b>TypeScript, bu depoda.</b> <code>packages/sdk</code> klasöründe; hızlı başlangıç örneğini CI derler. Henüz npm'de değil. Yalnızca test ağı için.",

  // Questions and answers.
  "Is this real money?": "Bu gerçek para mı?",
  "No. Arrha is a testnet prototype on Stellar. It uses test USDC with no value, and it is not audited.":
    "Hayır. Arrha, Stellar test ağında çalışan bir prototiptir. Hiçbir değeri olmayan test USDC kullanır ve bağımsız denetimi yapılmamıştır.",
  "Where is the money during a hold?": "Ön provizyon süresince para nerede durur?",
  "In the customer's own wallet. The held part cannot be spent until the merchant captures or releases it, or the hold ends. Arrha never holds funds.":
    "Müşterinin kendi cüzdanında. Bloke kısım, işletme tahsil edene, serbest bırakana ya da süre dolana kadar harcanamaz. Para hiçbir zaman Arrha'ya geçmez.",
  "Can the merchant take more than I approved?": "İşletme, onayladığımdan fazlasını alabilir mi?",
  "No. The contract refuses any capture above the approved amount, and any capture after the hold's end time.":
    "Hayır. Sözleşme, onaylanan tutarı aşan her tahsilatı reddeder. Süre dolduktan sonra gelen tahsilatı da reddeder.",
  "What if the merchant never captures or releases?":
    "İşletme tahsilat da yapmaz, kalanı da serbest bırakmazsa ne olur?",
  "The hold ends at its end time. After that nothing can be captured and the money is free again, with nobody needing to act.":
    "Bitiş zamanı gelince ön provizyon sona erer. Artık tahsilat yapılamaz ve para yeniden kullanılabilir. Kimsenin bir şey yapması gerekmez.",
  "Can the customer cancel a hold?": "Müşteri ön provizyonu iptal edebilir mi?",
  "Not once it is approved: that is what makes it a guarantee. The customer can decline a request before approving it.":
    "Onayladıktan sonra edemez; ön provizyonu güvence yapan da budur. Onaylamadan önce ise isteği reddedebilir.",
  "Do I need a crypto wallet app?": "Kripto cüzdanı uygulaması gerekir mi?",
  "No. Your wallet is a smart account you open with a passkey: Face ID, Touch ID or your device PIN. There is nothing to install and no seed phrase to keep. On testnet a sponsor pays the network fees.":
    "Hayır. Cüzdanınız, geçiş anahtarıyla açtığınız bir akıllı hesaptır: Face ID, Touch ID veya cihazınızın PIN'i yeter. Uygulama kurmanız ya da kurtarma kelimeleri saklamanız gerekmez. Test ağında işlem ücretini Arrha karşılar.",
  "How long can a hold last?": "Ön provizyon ne kadar sürebilir?",
  "Up to 31 days. The merchant picks the end time when asking; the customer sees it before approving.":
    "En fazla 31 gün. Bitiş zamanını, ön provizyonu isterken işletme seçer; müşteri onaylamadan önce görür.",
  "Is it audited?": "Bağımsız denetimi yapıldı mı?",
  "No. The contracts have unit tests, including attacks such as over-capture, capture after expiry, replay and a payer trying to drain held funds. An audit comes before any mainnet use.":
    "Hayır. Sözleşmelerin birim testleri var. Bu testler saldırıları da dener: fazla tahsilat, süre dolduktan sonra tahsilat, aynı işlemi yeniden gönderme, ödeyenin bloke parayı boşaltmaya çalışması. Denetim yapılmadan ana ağda kullanılmayacak.",

  // The ledger's live rows.
  "Hold##noun": "Ön provizyon",
  "Capture##noun": "Tahsilat",
  "Release##noun": "Serbest bırakma",
  "{amount} held": "{amount} bloke",
  "{amount} released": "{amount} serbest bırakıldı",
  "{amount} captured": "{amount} tahsil edildi",
  "{amount} captured, {left} still held": "{amount} tahsil edildi, {left} hâlâ bloke",
  "Loading recent holds from testnet": "Test ağındaki son ön provizyonlar yükleniyor",
  "Stellar testnet did not answer just now, so there is nothing live to show. The contract IDs below still link to every record on stellar.expert.":
    "Stellar test ağı şu an yanıt vermiyor, bu yüzden canlı kayıt gösteremiyoruz. Tüm kayıtlara aşağıdaki sözleşme numaralarından, stellar.expert'te ulaşabilirsiniz.",
  "No Arrha holds on testnet in the last few days. The testnet RPC keeps about a week of events.":
    "Son birkaç günde test ağında Arrha ön provizyonu yok. Test ağının RPC sunucusu yaklaşık bir haftalık kaydı saklar.",
  "Recent Arrha holds on Stellar testnet, newest first":
    "Stellar test ağındaki son Arrha ön provizyonları, yeniden eskiye",
  "wallet <a>{wallet}</a> to merchant <b>{merchant}</b>":
    "cüzdan <a>{wallet}</a>, işletme <b>{merchant}</b>",

  // One stay on the product's own screens.
  "200 asked": "200 istendi",
  "At check-in the desk asks for a 200 USDC hold. The guest gets a link or a QR code.":
    "Girişte resepsiyon 200 USDC ön provizyon ister. Misafire bir bağlantı ya da QR kod gelir.",
  "The guest approves with a passkey. The 200 is reserved inside the guest's own wallet.":
    "Misafir geçiş anahtarıyla onaylar. 200 USDC, misafirin kendi cüzdanında ayrılır.",
  "At checkout the desk captures what the stay cost, never more than the 200 approved.":
    "Çıkışta resepsiyon konaklamanın tutarını tahsil eder; onaylanan 200 USDC aşılamaz.",
  "The desk releases the other 60. It never left the guest's wallet.":
    "Resepsiyon kalan 60 USDC'yi serbest bırakır. Bu para misafirin cüzdanından hiç çıkmamıştı.",
  "USDC asked": "USDC istendi",
  "USDC held": "USDC bloke",
  "USDC captured": "USDC tahsil edildi",
  "Room 204, three nights": "Oda 204, üç gece",
  "Waiting for the guest to approve. Nothing is held yet.":
    "Misafirin onayı bekleniyor. Henüz bloke edilen tutar yok.",
  "Verified on chain, 2 d 23 h left": "Zincir üzerinde doğrulandı, 2 gün 23 saat kaldı",
  "Release the rest": "Kalanı serbest bırak",
  Decline: "Reddet",
  "Your USDC": "USDC bakiyeniz",
  "Hotel Galata can take up to {amount}. The held part cannot be spent meanwhile.":
    "Hotel Galata en fazla {amount} tahsil edebilir. Bloke edilen kısım bu sürede harcanamaz.",
  "One hotel stay, step by step": "Adım adım bir otel konaklaması",
  "Approve a hold with a passkey.": "Ön provizyonu geçiş anahtarıyla onaylayın.",
  "The hotel asks to hold up to 200. The guest checks the amount and the end date, then approves with Face ID or a fingerprint. A passkey is all it takes.":
    "Otel 200 USDC'ye kadar ön provizyon ister. Misafir tutarı ve bitiş tarihini görür, Face ID ya da parmak iziyle onaylar. Bir geçiş anahtarı yeter.",
  "The money stays in the guest's wallet.": "Para misafirin cüzdanında kalır.",
  "The 200 is marked held, not sent. The hotel can take up to that amount, only until the hold ends. A rule on chain stops the guest moving it away meanwhile.":
    "200 USDC gönderilmez, yalnızca bloke edilir. Otel, süre dolana kadar en fazla bu tutarı tahsil edebilir. Misafir de bu sırada parayı başka yere gönderemez; zincir üzerindeki bir kural engeller.",
  "Capture what was used. The rest is free.": "Kullanılan tahsil edilir, kalanı serbest kalır.",
  "At checkout the hotel takes 140. The other 60 is free again in the same moment, with nothing to refund and nobody to chase.":
    "Çıkışta otel 140 USDC tahsil eder. Kalan 60 USDC aynı anda yeniden kullanılabilir. Ne iade beklenir ne de kimsenin peşine düşülür.",

  // The hotel counter scene and its transcript.
  "Hold on": "Bir dakika",
  "That deposit? Let me show you what it really does.":
    "Şu depozito var ya? Arri size aslında ne olduğunu göstersin.",
  "1 of 4 · Seal and hold": "1/4 · Bloke et",
  "Held, not taken. The 200 stays in your own wallet.":
    "Bloke edildi, alınmadı. 200 USDC kendi cüzdanınızda.",
  "2 of 4 · Keep time": "2/4 · Süreyi izle",
  "Until 22 Dec, 11:00. Not a minute longer.": "Bitiş 22 Aralık 11:00. Bir dakika bile uzamaz.",
  "3 of 4 · Guard the capture": "3/4 · Tahsilatı koru",
  "Only what was used: 140 crosses to the hotel.": "Yalnızca kullanılan: otele 140 USDC geçer.",
  "201 of 200? Never more than you approved.": "200 yerine 201 mi? Onayladığınızdan fazlası olmaz.",
  "4 of 4 · Let go": "4/4 · Serbest bırak",
  "The rest is yours again.": "Kalanı yeniden kullanabilirsiniz.",
  "Deposit asked": "Depozito istendi",
  "Held until 22 Dec, 11:00": "Bloke, bitiş 22 Aralık 11:00",
  "Took 140.00": "140,00 tahsil edildi",
  "61.00 refused": "61,00 reddedildi",
  "Done. 60.00 released": "Bitti. 60,00 serbest",
  "60.00 released to you": "60,00 yeniden kullanılabilir",
  "61.00 more was refused: 201 of 200": "61,00 daha istendi, reddedildi: sınır 200",
  "Hotel Galata took 140.00": "Hotel Galata 140,00 tahsil etti",
  "You approved a 200.00 hold with your passkey":
    "Geçiş anahtarınızla 200,00 ön provizyonu onayladınız",
  "Held for Hotel Galata": "Hotel Galata için bloke",
  "until 22 Dec, 11:00": "bitiş 22 Aralık 11:00",
  "Room 204 · 2 nights": "Oda 204 · 2 gece",
  Deposit: "Depozito",
  "Passkey wallet": "Geçiş anahtarlı cüzdan",
  Ends: "Bitiş",
  "22 Dec, 11:00": "22 Aralık 11:00",
  "Can take": "Tahsilat sınırı",
  "Up to {amount}": "En fazla {amount}",
  "Karaköy, Istanbul": "Karaköy, İstanbul",
  "Bosphorus view double": "Boğaz manzaralı çift kişilik oda",
  "Sun 20 Dec": "20 Aralık Paz",
  "Check-out": "Çıkış",
  "Tue 22 Dec": "22 Aralık Sal",
  "2 nights · 2 guests · breakfast included": "2 gece · 2 misafir · kahvaltı dahil",
  "Free cancellation until 18 Dec": "18 Aralık'a kadar ücretsiz iptal",
  "Pay at the hotel": "Ödeme otelde",
  Reserve: "Rezervasyon yap",
  "A deposit of 200 will be held on your card.": "Kartınızdan 200 depozito için provizyon alınır.",
  "Until.": "Süreli.",
  "Never more.": "Fazlası yok.",
  "Yours.": "Sizin.",
  "Get a beta code": "Beta kodu alın",
  "How a hold works": "Ön provizyon nasıl işler?",
  "What happens to a hotel deposit with Arrha": "Arrha ile otel depozitosuna ne olur?",
  "Scroll to see what happens to that deposit": "O depozitoya ne olduğunu görmek için kaydırın",
  "Card-style holds for USDC": "USDC için kart tarzı ön provizyon",
  "The deposit stays yours until the bill is final.":
    "Hesap kesinleşene kadar depozito sizde kalır.",
  "The guest approves a limit with a passkey. The money stays in the guest's own wallet, sealed by a contract rule. The hotel can take up to that limit before it expires. Everything else is free again.":
    "Misafir geçiş anahtarıyla bir limit onaylar. Para kendi cüzdanında kalır, bir sözleşme kuralıyla bloke edilir. Otel, süre dolana kadar en fazla bu limiti tahsil edebilir. Kalanı yeniden kullanılabilir.",
  "Testnet prototype. Test USDC only. Built on Stellar. Not audited.":
    "Test ağında çalışan bir prototip. Yalnızca test USDC. Stellar üzerinde geliştirildi. Bağımsız denetimi yapılmadı.",
  "What if they never charge?": "Otel hiç tahsil etmezse?",
  "Then the hold simply ends.": "O zaman ön provizyon kendiliğinden biter.",
  "At 22 Dec, 11:00 the sand runs out and the ring fades on its own. All 200 is free in the guest's wallet again, and from then on the contract refuses any charge. Nobody has to press anything.":
    "22 Aralık 11:00'de kum biter, halka kendiliğinden kaybolur. Misafir 200 USDC'nin tamamını yeniden kullanabilir. O andan sonra sözleşme her tahsilatı reddeder. Kimsenin bir düğmeye basması gerekmez.",
  "Hotel Galata asks to hold 200 USDC until 22 Dec, 11:00.":
    "Hotel Galata, 22 Aralık 11:00'e kadar 200 USDC ön provizyon ister.",
  "The guest approves with a passkey. The 200 stays in the guest's own wallet, sealed by the hold. Nothing moves yet.":
    "Misafir geçiş anahtarıyla onaylar. 200 USDC misafirin kendi cüzdanında kalır, yalnızca bloke edilir. Henüz hiçbir para hareket etmez.",
  "Checkout: the hotel takes 140 for the stay. A try at 61 more, 201 of the 200, is refused by the network: never more than the guest approved.":
    "Çıkışta otel konaklama için 140 USDC tahsil eder. 61 daha isterse toplam 201 olur ve ağ reddeder: misafirin onayladığı tutar aşılamaz.",
  "The remaining 60 is free again in the guest's wallet, at once.":
    "Kalan 60 USDC, misafirin cüzdanında hemen yeniden kullanılabilir.",
  "Expiry, the other ending": "Öteki son: süre dolar",
  "If the hotel never charges, the hold ends on its own at 22 Dec, 11:00 and all 200 is free again.":
    "Otel hiç tahsil etmezse ön provizyon 22 Aralık 11:00'de kendiliğinden biter ve 200 USDC'nin tamamı yeniden kullanılabilir.",
  "One stay, five moments": "Bir konaklama, beş an",
  "One stay, two possible endings.": "Bir konaklama, iki olası son.",
};

import type { Dictionary } from "../translate.ts";

export const landing: Dictionary = {
  // The slogan and the site's description (lib/slogan.ts, the root layout).
  "Pay the real amount.": "Gerçek tutarı ödeyin.",
  "Arrha - Pay the real amount.": "Arrha - Gerçek tutarı ödeyin.",
  "Approve a limit once. Pay only for what you use.":
    "Limiti bir kez onaylayın. Yalnızca kullandığınız kadar ödeyin.",
  "Pay the real amount. Approve a limit once. Pay only for what you use. Card-style holds in USDC. Built on Stellar. Testnet only.":
    "Gerçek tutarı ödeyin. Limiti bir kez onaylayın. Yalnızca kullandığınız kadar ödeyin. Test USDC ile kart tarzı ön provizyon demosu. Stellar üzerinde geliştirildi. Yalnızca test ağında çalışır.",

  // The landing page.
  "Testnet prototype. Built on Stellar. Not audited.":
    "Test ağında çalışan bir prototip. Stellar üzerinde geliştirildi. Denetimden geçmedi.",
  "Mock backend: holds and balances are not on chain":
    "Benzetim modu: ön provizyonlar ve bakiyeler zincir üzerinde değil",
  "This build runs the mock backend: holds are simulated in your browser. The testnet records below are real.":
    "Bu sürüm benzetim modunda çalışıyor: ön provizyonlar tarayıcınızda canlandırılıyor. Aşağıdaki test ağı kayıtları ise gerçek.",
  "On chain, and open to check.": "Zincir üzerinde, kontrol etmek serbest.",
  "The contract refuses any charge above the hold":
    "Sözleşme, ön provizyonu aşan her tahsilatı reddeder",
  "Every hold is a public testnet record":
    "Her ön provizyon, test ağında herkese açık bir kayıttır",
  "{name} contract": "{name} sözleşmesi",
  "Join the beta.": "Betayı deneyin.",
  "A closed beta on Stellar testnet, with test USDC.":
    "Stellar test ağında, test USDC ile kapalı beta.",

  // The scroll story.
  "Held.": "Bloke.",
  "140.": "140",
  "No.": "Olmaz.",
  "Free.": "Serbest.",
  "A passkey is all it takes.": "Bir geçiş anahtarı yeter.",
  "Hotel Galata, 3 nights": "Hotel Galata, 3 gece",
  "Known at checkout": "Çıkışta belli olur",
  "Your wallet": "Cüzdanınız",
  "Hotel Galata asks for a limit": "Hotel Galata limit istiyor",
  "Up to 200 USDC": "En fazla 200 USDC",
  Held: "Bloke",
  Free: "Kullanılabilir",
  Refused: "Reddedildi",
  "Some bills are only known at the end.": "Bazı hesaplar ancak sonunda belli olur.",
  "Approve a limit once, with Face ID. The money stays in your wallet.":
    "Limiti Face ID ile bir kez onaylayın. Para cüzdanınızda kalır.",
  "Checkout: the hotel takes the real amount.": "Çıkışta otel yalnızca gerçek tutarı tahsil eder.",
  "201 of 200? Refused by the network, not by a promise.":
    "200 yerine 201 mi? Reddeden bir söz değil, ağın kendisi.",
  "The rest frees itself.": "Kalanı kendiliğinden serbest kalır.",
  "Real transactions on Stellar testnet.": "Stellar test ağında gerçek işlemler.",
  "Passkey signature": "Geçiş anahtarıyla imza",
  "Your phone is the wallet": "Cüzdan, telefonunuzun kendisi",
  "No app, no seed phrase": "Uygulama yok, gizli kelimeler yok",
  "Soroban rule on your wallet": "Cüzdanınızda bir Soroban kuralı",
  "Only Hotel Galata": "Yalnızca Hotel Galata",
  "Until a set ledger, about 5 s each": "Bitişi bir defter numarası",
  "Merchant signs the capture": "Tahsilatı işletme imzalar",
  "USDC on Stellar": "Stellar üzerinde USDC",
  "Settles in seconds": "Saniyeler içinde kesinleşir",
  "OverCapture: 201 > 200": "OverCapture: 201 > 200",
  "Checked by the contract, every call": "Sözleşme her çağrıyı denetler",
  "Released by the hotel": "Otel serbest bırakır",
  "Or by itself at expiry": "Ya da süre dolunca kendiliğinden",
  "Fees paid by a sponsor": "İşlem ücretini Arrha karşılar",
  "Testnet only, not audited": "Yalnızca test ağı, denetlenmedi",
  "Arrha. Pay the real amount. Approve a limit once. Pay only for what you use. A passkey is all it takes: no wallet app to install.":
    "Arrha. Gerçek tutarı ödeyin. Limiti bir kez onaylayın. Yalnızca kullandığınız kadar ödeyin. Bir geçiş anahtarı yeter: cüzdan uygulaması kurmak gerekmez.",
  "Some bills are only known at the end: a hotel stay is a question mark until checkout.":
    "Bazı hesaplar ancak sonunda belli olur: otel faturası çıkışa kadar bir soru işaretidir.",
  "The guest approves a limit of 200 of their 500 USDC for Hotel Galata once, with Face ID. The passkey signs on Stellar: no app, no seed phrase. The 200 stays in the guest's own wallet, held by a Soroban rule on that wallet that only Hotel Galata can capture through, until a set ledger (one closes about every 5 seconds).":
    "Misafir, 500 USDC bakiyesinin 200 USDC'lik kısmı için Hotel Galata'ya bir kez, Face ID ile limit onayı verir. İşlemi Stellar üzerinde geçiş anahtarı imzalar: uygulama da gizli kelimeler de gerekmez. 200 USDC misafirin kendi cüzdanında kalır. Cüzdandaki bir Soroban kuralı bu parayı bloke eder; belirlenen deftere kadar yalnızca Hotel Galata tahsilat yapabilir (yaklaşık 5 saniyede bir defter kapanır).",
  "At checkout the hotel takes the real amount: 140 of the 200, in USDC on Stellar, settled in seconds. Only that moves.":
    "Çıkışta otel gerçek tutarı tahsil eder: 200 USDC'nin 140'ı. İşlem Stellar üzerinde saniyeler içinde kesinleşir. Yalnızca bu tutar el değiştirir.",
  "A try at 61 more, 201 of the 200, is refused by the contract on the network itself, not by a promise.":
    "Otel 61 daha istediğinde toplam 201'e çıkar ve 200 sınırını aşar. Bunu bir söz değil, ağdaki sözleşmenin kendisi reddeder.",
  "The rest frees itself: the hotel releases the last 60, or at the latest the hold expires.":
    "Kalanı serbest kalır: son 60 USDC'yi otel serbest bırakır, bırakmazsa ön provizyonun süresi dolar.",
  "This runs as real transactions on Stellar testnet, with fees paid by a sponsor. Testnet only, not audited.":
    "Bunlar Stellar test ağında, test parasıyla yapılan gerçek işlemlerdir; işlem ücretini Arrha karşılar. Yalnızca test ağında çalışır, denetimden geçmedi.",

  // The guided demo's bar (components/story, lib/story).
  "You are the front desk": "Şu an resepsiyondasınız",
  "You are the guest": "Şu an misafirsiniz",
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
  "ledger 512 044": "defter 512 044",

  // Use cases.
  "A hotel stay": "Otelde konaklama",
  "Held at check-in for the room and extras; captured at checkout.":
    "Girişte oda ve ekstralar için bloke edilir, çıkışta tahsil edilir.",
  "An EV charging session": "Elektrikli araç şarjı",
  "A cap before the cable locks; the session's real kWh after.":
    "Kablo kilitlenmeden önce bir üst sınır, şarj bitince gerçek kWh tutarı.",
  "An AI agent's budget": "Yapay zekâ ajanının bütçesi",
  "A ceiling for one job; the agent's merchant takes only what the job used.":
    "Tek bir iş için üst sınır. İşletme yalnızca o işin harcadığını tahsil eder.",
  "An order sold by weight": "Tartıyla satılan sipariş",
  "Held at the order; captured when the goods are weighed and packed.":
    "Sipariş verilirken bloke edilir, ürün tartılıp paketlenince tahsil edilir.",
  "Charged##label": "Tahsilat",
  Freed: "Serbest",

  // The hold slider.
  "Hotel Galata asks to hold 200 USDC until Mon 12:00":
    "Hotel Galata 200 USDC ön provizyon istiyor, bitiş Pzt 12:00",
  "Guest approves with a passkey: 200 held":
    "Misafir geçiş anahtarıyla onaylıyor: 200 bloke edildi",
  "Front desk captures 140": "Resepsiyon 140 tahsil ediyor",
  "61 more refused by the network: 201 of 200":
    "Ağ 61 daha alınmasını reddediyor: toplam 201, sınır 200",
  "Front desk releases the other 60": "Resepsiyon kalan 60 tutarını serbest bırakıyor",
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
    "{clock}: otel 140 tahsil etti. 61 daha istedi; toplam 201 olup 200 sınırını aştığı için ağ reddetti. Kalan 60 hâlâ bloke.",
  "{clock}: the hotel captured 140. The other 60 is still held.":
    "{clock}: otel 140 tahsil etti. Kalan 60 hâlâ bloke.",
  "{clock}: the hold is over. The guest paid 140 and kept the rest.":
    "{clock}: ön provizyon sona erdi. Misafir 140 ödedi, kalanı kendisinde.",
  "{clock}: 60 is free again. The guest paid 140, exactly what the stay cost.":
    "{clock}: 60 yeniden kullanılabilir. Misafir 140 ödedi, yani konaklamanın tam tutarını.",
  "Request##noun": "İstek",
  Captured: "Tahsil edildi",
  Ended: "Sona erdi",
  "Time in the stay": "Konaklamada zaman",
  "Jump to a moment": "Bir ana geçin",
  "Guest wallet": "Misafir cüzdanı",
  "The held money never leaves this wallet until it is captured.":
    "Bloke edilen para, tahsil edilene kadar bu cüzdandan çıkmaz.",
  Received: "Tahsil edilen",
  "Can still take": "Hâlâ alabileceği",
  "On chain, so far": "Şu ana kadar zincir üzerinde",
  "An illustration with made-up ids. Real holds are in the ledger below.":
    "Bu bir canlandırma, işlem numaraları uydurma. Gerçek ön provizyonlar aşağıdaki defterde.",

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
  "Screen from the guest wallet": "Misafir cüzdanından bir ekran",
  "Hotel Galata, front desk": "Hotel Galata, resepsiyon",
  "asks you to hold": "sizden ön provizyon istiyor",
  "Approve hold": "Ön provizyonu onayla",
  "Face ID, Touch ID or your device PIN confirms it.":
    "Face ID, Touch ID veya cihazınızın PIN'iyle onaylanır.",
  "Screen from the front desk": "Resepsiyondan bir ekran",
  "Room 204": "Oda 204",
  "Capture amount (USDC)": "Tahsil edilecek tutar (USDC)",
  "{amount} left to capture": "Tahsil edilebilecek kalan tutar: {amount}",
  Capture: "Tahsil et",
  Authorize: "Onayla",
  "200 held": "200 bloke",
  "The customer approves a hold with a passkey. The money stays in their own wallet, reserved for this merchant, up to this amount, until this time.":
    "Müşteri ön provizyonu geçiş anahtarıyla onaylar. Para kendi cüzdanında kalır; yalnızca bu işletme için, bu tutara ve bu saate kadar ayrılır.",
  "140 captured": "140 tahsil edildi",
  "When the final amount is known, the merchant captures it. Once or in parts, never more than approved, never after the hold ends.":
    "Kesin tutar belli olunca işletme tahsil eder. Tek seferde ya da parça parça olabilir; ama onaylanandan fazlası ve süre dolduktan sonrası olmaz.",
  Release: "Serbest bırak",
  "60 released": "60 serbest",
  "The merchant releases the rest, in the same step or later. If nobody acts, the hold expires and the rest is free again.":
    "İşletme kalanı aynı adımda ya da daha sonra serbest bırakır. Kimse bir şey yapmazsa süre dolar ve kalan yeniden kullanılabilir.",

  // The rules the contract enforces.
  "{amount} USDC would reach into held funds.": "{amount} USDC göndermek bloke tutara dokunur.",
  "a passkey wallet with the guard": "korumalı, geçiş anahtarlı cüzdan",
  "a hold, at most 31 days": "en fazla 31 günlük ön provizyon",
  "through the hold rule": "ön provizyon kuralı üzerinden",
  "any other contract": "başka bir sözleşme",
  "fee above the ceiling": "tavanı aşan ücret",
  "too many requests": "çok fazla istek",
  "The fee sponsor's allowlist": "Ücret sponsorunun izin listesi",
  signs: "imzalar",
  refuses: "reddeder",
  "Never more than approved.": "Asla onaylanandan fazlası değil.",
  "The hold rule caps every capture at the approved amount. The desk warns first; a call sent anyway is refused by the contract.":
    "Ön provizyon kuralı her tahsilatı onaylanan tutarla sınırlar. Önce resepsiyon ekranı uyarır; yine de gönderilen çağrıyı sözleşme reddeder.",
  "More than the 200.00 left. The network will refuse it.":
    "Kalan 200,00 tutarından fazla. Ağ bunu reddeder.",
  "Nothing after the end.": "Süre dolunca tahsilat yok.",
  "Every hold has an end time on chain. After it, no capture goes through and the money is free without anyone acting.":
    "Her ön provizyonun bitiş zamanı zincir üzerinde yazılıdır. Ondan sonra hiçbir tahsilat geçmez ve kimsenin bir şey yapmasına gerek kalmadan para serbest kalır.",
  "Held money stays put.": "Bloke edilen para yerinde durur.",
  "A guard on the wallet refuses any spend that would dip into held funds, even one the payer signs. The payer cannot remove an active hold either.":
    "Cüzdandaki koruma, bloke edilen paraya dokunan her harcamayı reddeder; ödeyen imzalasa bile. Ödeyen, etkin bir ön provizyonu da kaldıramaz.",
  "Only the payer's passkey opens a hold.":
    "Ön provizyonu yalnızca ödeyenin geçiş anahtarı başlatır.",
  "No hold exists until the payer signs it on their own device. There are no automatic payments and no stored card to charge.":
    "Ödeyen kendi cihazında imzalamadan ön provizyon oluşmaz. Otomatik ödeme yoktur, çekim yapılacak kayıtlı kart da yoktur.",
  "The fee sponsor signs only Arrha calls.": "Ücret sponsoru yalnızca Arrha çağrılarını imzalar.",
  "Network fees on testnet are paid by a sponsor that is fail-closed: an allowlist of exact calls, a fee ceiling per action, a daily budget and rate limits.":
    "Test ağındaki işlem ücretlerini Arrha'nın sponsoru karşılar. Sponsor, emin olmadığı hiçbir şeyi imzalamaz: tam çağrı listesi, işlem başına ücret tavanı, günlük bütçe ve istek sınırı vardır.",

  // Developers.
  "Example: verify, capture and release": "Örnek: doğrulama, tahsilat ve serbest bırakma",
  "<b>Verify before you trust.</b> <code>verifyHold</code> checks the wallet came from the Arrha factory, the guard is in place and the hold names you, this token and enough time left. Any doubt is a no.":
    "<b>Güvenmeden önce doğrulayın.</b> <code>verifyHold</code>, cüzdanın Arrha fabrikasından çıktığını, korumanın yerinde olduğunu, ön provizyonun size ve bu token'a ait olduğunu ve yeterli süre kaldığını kontrol eder. En küçük şüphede yanıt hayırdır.",
  "<b>Unsigned calls out, as base64 XDR.</b> You sign capture and release with your own key, through the hold rule and nothing else.":
    "<b>İmzasız çağrılar, base64 XDR olarak.</b> Tahsilatı ve serbest bırakmayı kendi anahtarınızla, yalnızca ön provizyon kuralı üzerinden imzalarsınız.",
  "<b>TypeScript, in the repository.</b> <code>packages/sdk</code>, with a quickstart that CI compiles. Not on npm yet. Testnet only.":
    "<b>TypeScript, depoda hazır.</b> <code>packages/sdk</code> içinde, CI'ın derlediği bir hızlı başlangıç örneğiyle. Henüz npm'de değil. Yalnızca test ağı için.",

  // Questions and answers.
  "Is this real money?": "Bu gerçek para mı?",
  "No. Arrha is a testnet prototype on Stellar. It uses test USDC with no value, and it is not audited.":
    "Hayır. Arrha, Stellar test ağında çalışan bir prototiptir. Hiçbir değeri olmayan test USDC kullanır ve denetimden geçmemiştir.",
  "Where is the money during a hold?": "Ön provizyon sırasında para nerede durur?",
  "In the customer's own wallet. The held part cannot be spent until the merchant captures or releases it, or the hold ends. Arrha never holds funds.":
    "Müşterinin kendi cüzdanında. Bloke edilen kısım, işletme tahsil edene ya da serbest bırakana veya süre dolana kadar harcanamaz. Para hiçbir zaman Arrha'da durmaz.",
  "Can the merchant take more than I approved?": "İşletme, onayladığımdan fazlasını alabilir mi?",
  "No. The contract refuses any capture above the approved amount, and any capture after the hold's end time.":
    "Hayır. Sözleşme, onaylanan tutarı aşan ve süre dolduktan sonra gelen her tahsilatı reddeder.",
  "What if the merchant never captures or releases?":
    "İşletme ne tahsil eder ne de serbest bırakırsa?",
  "The hold ends at its end time. After that nothing can be captured and the money is free again, with nobody needing to act.":
    "Ön provizyon, bitiş zamanında sona erer. Ondan sonra tahsilat yapılamaz ve para kimsenin bir şey yapmasına gerek kalmadan yeniden kullanılabilir.",
  "Can the customer cancel a hold?": "Müşteri ön provizyonu iptal edebilir mi?",
  "Not once it is approved: that is what makes it a guarantee. The customer can decline a request before approving it.":
    "Onayladıktan sonra edemez; onu güvence yapan da budur. Müşteri, onaylamadan önce isteği reddedebilir.",
  "Do I need a crypto wallet app?": "Kripto cüzdanı uygulaması gerekiyor mu?",
  "No. Your wallet is a smart account you open with a passkey: Face ID, Touch ID or your device PIN. There is nothing to install and no seed phrase to keep. On testnet a sponsor pays the network fees.":
    "Hayır. Cüzdanınız, geçiş anahtarıyla açtığınız bir akıllı hesaptır: Face ID, Touch ID veya cihazınızın PIN'i yeter. Kurulacak uygulama, saklanacak gizli kelimeler yoktur. Test ağında işlem ücretini Arrha karşılar.",
  "How long can a hold last?": "Ön provizyon ne kadar sürebilir?",
  "Up to 31 days. The merchant picks the end time when asking; the customer sees it before approving.":
    "En fazla 31 gün. Bitiş zamanını işletme istek sırasında seçer, müşteri de onaylamadan önce görür.",
  "Is it audited?": "Denetimden geçti mi?",
  "No. The contracts have unit tests, including attacks such as over-capture, capture after expiry, replay and a payer trying to drain held funds. An audit comes before any mainnet use.":
    "Hayır. Sözleşmelerin birim testleri var; fazla tahsilat, süre dolduktan sonra tahsilat, işlemi yeniden gönderme ve ödeyenin bloke edilen parayı boşaltmaya çalışması gibi saldırılar da test ediliyor. Ana ağda herhangi bir kullanımdan önce denetim yapılacak.",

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
    "Stellar test ağı şu an yanıt vermedi, bu yüzden canlı kayıt gösteremiyoruz. Aşağıdaki sözleşme kimliklerinden stellar.expert'teki tüm kayıtlara yine ulaşabilirsiniz.",
  "No Arrha holds on testnet in the last few days. The testnet RPC keeps about a week of events.":
    "Son birkaç günde test ağında Arrha ön provizyonu yok. Test ağının RPC sunucusu yaklaşık bir haftalık kaydı saklar.",
  "Recent Arrha holds on Stellar testnet, newest first":
    "Stellar test ağındaki son Arrha ön provizyonları, en yenisi üstte",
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
    "Resepsiyon kalan 60 USDC'yi serbest bırakır. Bu para misafirin cüzdanından hiç çıkmadı.",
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
    "Otel en fazla 200 USDC için ön provizyon ister. Misafir tutara ve bitiş tarihine bakar, Face ID ya da parmak iziyle onaylar. Bir geçiş anahtarı yeter.",
  "The money stays in the guest's wallet.": "Para misafirin cüzdanında kalır.",
  "The 200 is marked held, not sent. The hotel can take up to that amount, only until the hold ends. A rule on chain stops the guest moving it away meanwhile.":
    "200 USDC gönderilmez, yalnızca bloke edilir. Otel, süre dolana kadar en fazla bu tutarı tahsil edebilir. Bu sırada misafirin parayı başka yere taşımasını zincir üzerindeki bir kural engeller.",
  "Capture what was used. The rest is free.": "Kullanılan tahsil edilir. Kalanı serbest kalır.",
  "At checkout the hotel takes 140. The other 60 is free again in the same moment, with nothing to refund and nobody to chase.":
    "Çıkışta otel 140 USDC tahsil eder. Kalan 60 USDC aynı anda yeniden kullanılabilir. İade beklemek de birinin peşine düşmek de gerekmez.",

  // The hotel counter scene and its transcript.
  "Hold on": "Bir dakika",
  "That deposit? Let me show you what it really does.":
    "Şu depozito mu? Arri aslında ne olduğunu göstersin.",
  "1 of 4 · Seal and hold": "1/4 · Mühürle ve tut",
  "Held, not taken. The 200 stays in your own wallet.":
    "Bloke edildi, alınmadı. 200 USDC kendi cüzdanınızda.",
  "2 of 4 · Keep time": "2/4 · Süreyi tut",
  "Until 22 Dec, 11:00. Not a minute longer.": "Bitiş 22 Aralık 11:00. Bir dakika bile uzamaz.",
  "3 of 4 · Guard the capture": "3/4 · Tahsilatı koru",
  "Only what was used: 140 crosses to the hotel.": "Yalnızca kullanılan: otele 140 geçer.",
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
  "Can take": "Alabileceği",
  "Up to {amount}": "En fazla {amount}",
  "Karaköy, Istanbul": "Karaköy, İstanbul",
  "Bosphorus view double": "Boğaz manzaralı çift kişilik oda",
  "Check-in": "Giriş",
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
    "Misafir geçiş anahtarıyla bir limit onaylar. Para misafirin kendi cüzdanında kalır, bir sözleşme kuralıyla bloke edilir. Otel, süre dolana kadar en fazla bu limiti tahsil edebilir. Geri kalan her şey yeniden kullanılabilir.",
  "Testnet prototype. Test USDC only. Built on Stellar. Not audited.":
    "Test ağında çalışan bir prototip. Yalnızca test USDC. Stellar üzerinde geliştirildi. Denetimden geçmedi.",
  "What if they never charge?": "Otel hiç tahsil etmezse?",
  "Then the hold simply ends.": "O zaman ön provizyon kendiliğinden biter.",
  "At 22 Dec, 11:00 the sand runs out and the ring fades on its own. All 200 is free in the guest's wallet again, and from then on the contract refuses any charge. Nobody has to press anything.":
    "22 Aralık 11:00'de kum biter, halka kendiliğinden kaybolur. 200 USDC'nin tamamı misafirin cüzdanında yeniden kullanılabilir. O andan sonra sözleşme her tahsilatı reddeder. Kimsenin bir düğmeye basması gerekmez.",
  "Hotel Galata asks to hold 200 USDC until 22 Dec, 11:00.":
    "Hotel Galata 200 USDC ön provizyon ister, bitiş 22 Aralık 11:00.",
  "The guest approves with a passkey. The 200 stays in the guest's own wallet, sealed by the hold. Nothing moves yet.":
    "Misafir geçiş anahtarıyla onaylar. 200 USDC misafirin kendi cüzdanında kalır, yalnızca bloke edilir. Henüz hiçbir para hareket etmez.",
  "Checkout: the hotel takes 140 for the stay. A try at 61 more, 201 of the 200, is refused by the network: never more than the guest approved.":
    "Çıkışta otel konaklama için 140 USDC tahsil eder. 61 daha isterse toplam 201 olur ve ağ reddeder: misafirin onayladığından fazlası alınamaz.",
  "The remaining 60 is free again in the guest's wallet, at once.":
    "Kalan 60 USDC, misafirin cüzdanında hemen yeniden kullanılabilir.",
  "Expiry, the other ending": "Diğer son: süre dolar",
  "If the hotel never charges, the hold ends on its own at 22 Dec, 11:00 and all 200 is free again.":
    "Otel hiç tahsil etmezse ön provizyon 22 Aralık 11:00'de kendiliğinden biter ve 200 USDC'nin tamamı yeniden kullanılabilir.",
  "One stay, five moments": "Bir konaklama, beş an",
  "One stay, two possible endings.": "Bir konaklama, iki olası son.",
};

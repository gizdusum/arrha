import type { Dictionary } from "../translate.ts";

export const site: Dictionary = {
  /* ---------- frame: top bar, menu, footer ---------- */
  "Arrha - Secure the promise, not the money.": "Arrha - Parayı değil, sözü güvenceye alın.",
  "How it works": "Nasıl çalışır",
  "Use cases": "Kullanım alanları",
  Safety: "Güvenlik",
  Ledger: "Defter",
  Developers: "Geliştiriciler",
  Product: "Ürün",
  "Merchant console": "İşletme paneli",
  "Guest wallet": "Misafir cüzdanı",
  "Beta access": "Beta erişimi",
  Project: "Proje",
  Brand: "Marka",
  Roadmap: "Yol haritası",
  Support: "Destek",
  "Straight answers": "Sık sorulan sorular",
  "Known limits": "Bilinen sınırlamalar",
  "Beta code help": "Beta kodu yardımı",
  Legal: "Yasal",
  Privacy: "Gizlilik",
  Terms: "Koşullar",
  Site: "Site",
  "Site pages": "Site sayfaları",
  Menu: "Menü",
  Home: "Ana sayfa",
  Theme: "Tema",
  Follow: "Bizi takip edin",
  "Testnet prototype. Built on Stellar. Not audited.":
    "Test ağında çalışan bir prototip. Stellar üzerinde geliştirildi. Bağımsız denetimi yapılmadı.",
  "Stellar testnet. No real funds.": "Stellar testnet (test ağı). Gerçek para yok.",
  Testnet: "Testnet",
  Beta: "Beta",
  "Enter the beta": "Betaya gir",
  "Open the app": "Uygulamayı aç",
  App: "Aç",
  "Pause motion": "Hareketi duraklat",
  "Play motion": "Hareketi oynat",
  Motion: "Hareket",
  "Switch to dawn theme": "Şafak temasına geç",
  "Switch to night theme": "Gece temasına geç",
  "The money stays where it is.": "Para yerinde durur.",
  "Only what was used ever moves.": "Yalnızca kullanılan tutar ödenir.",
  Footer: "Sayfa altı",
  "A technology demo on a test network, with test money. Not a payment service offered in Türkiye.":
    "Test ağında, test parasıyla çalışan bir teknoloji demosudur. Türkiye'de sunulan bir ödeme hizmeti değildir.",
  "Arrha on X": "X'te Arrha",
  "Arrha on GitHub": "GitHub'da Arrha",
  "Email Arrha": "Arrha'ya e-posta gönder",
  "Pause the animation": "Animasyonu duraklat",
  "Play the animation": "Animasyonu oynat",
  "Replay the animation": "Animasyonu baştan oynat",
  Personas: "Roller",
  Merchant: "İşletme",
  Guest: "Misafir",

  /* ---------- the four steps of a hold ---------- */
  Progress: "İlerleme",
  "Request##step": "İstek",
  "Guest approves": "Misafir onayı",
  "Charge##step": "Tahsilat",
  "Done##step": "Tamamlandı",
  "(done)": "(tamamlandı)",

  /* ---------- page not found ---------- */
  "Arrha: page not found": "Arrha: sayfa bulunamadı",
  "404, page not found": "404, sayfa bulunamadı",
  "This page does not exist.": "Böyle bir sayfa yok.",
  "The link may be mistyped or out of date. Nothing was held or charged.":
    "Bağlantı yanlış yazılmış ya da eskimiş olabilir. Hiçbir para bloke edilmedi ya da tahsil edilmedi.",
  "Back to the home page": "Ana sayfaya dön",
  "Lost.": "Kayıp.",
  "This page does not exist. Nothing was held or charged.":
    "Böyle bir sayfa yok. Hiçbir para bloke ya da tahsil edilmedi.",
  "Home is this way": "Ana sayfa bu yönde",

  /* ---------- the drawn scenes in the page heads ---------- */
  "Reading testnet…": "Test ağı okunuyor…",
  "Testnet did not answer": "Test ağı yanıt vermedi",
  "{ok} of {of} contracts match": "{ok}/{of} sözleşme eşleşiyor",
  "Refused##tag": "Reddedildi",
  "HOLD##tag": "BLOKE",
  "CAPTURE##tag": "TAHSİLAT",
  "RELEASE##tag": "SERBEST",
  "nothing new": "yeni kayıt yok",
  "reading…": "okunuyor…",
  "{amount} held": "{amount} bloke",
  "{amount} captured": "{amount} tahsil edildi",
  "{amount} released": "{amount} serbest bırakıldı",
  "Never more.": "Fazlası yok.",
  "Build.": "Kurun.",
  "Agreed.": "Anlaştık.",
  "Choose.": "Seçin.",

  /* ---------- how it works ---------- */
  "How it works: Arrha": "Arrha nasıl çalışır?",
  "One hold's life on Arrha: authorize, capture, release, or expiry. Built on Stellar.":
    "Arrha'da adım adım bir ön provizyon: onay, tahsilat, serbest bırakma ya da sürenin dolması. Stellar üzerinde geliştirildi.",
  "One hold, from request to release.": "Baştan sona bir ön provizyon.",
  "The money stays in the customer's wallet. Only what was used ever moves.":
    "Para misafirin cüzdanında kalır. Yalnızca kullanılan tutar ödenir.",
  "Approve.": "Onay.",
  "Approve a hold with a passkey.": "Ön provizyonu geçiş anahtarıyla onaylayın.",
  "Hold.": "Bloke.",
  "The money stays in your wallet.": "Para cüzdanınızda kalır.",
  "Release.": "Serbest.",
  "Only what was used moves. The rest is free.":
    "Yalnızca kullanılan tutar ödenir. Kalanı serbest kalır.",
  "Approve, hold, release.": "Onayla, bloke et, serbest bırak.",
  "Drag time across one stay.": "Zamanı kaydırın, konaklamayı izleyin.",
  "Friday 15:00 to Monday noon at Hotel Galata.":
    "Hotel Galata'da cuma 15:00'ten pazartesi öğlene kadar.",
  "The lifecycle": "Adım adım ön provizyon",
  "The merchant's desk asks for a hold: an amount, a token (USDC on testnet), and an end time of at most 31 days. It becomes a link or a QR code for the guest.":
    "İşletme ön provizyon ister: tutarı, para birimini (test ağında USDC) ve en geç 31 gün sonrası için bir bitiş zamanını seçer. İstek, misafire bağlantı ya da QR kod olarak ulaşır.",
  "Authorize##noun": "Onay",
  "The guest reads the terms in their wallet and approves with a passkey (Face ID, Touch ID or a device PIN). The wallet adds a hold rule for that merchant. No money moves.":
    "Misafir koşulları cüzdanında okur ve geçiş anahtarıyla (Face ID, Touch ID ya da cihaz PIN'i) onaylar. Cüzdana yalnızca bu işletme için bir ön provizyon kuralı eklenir. Para yerinden oynamaz.",
  "Hold##noun": "Ön provizyon",
  "While the hold is open, the wallet's guard refuses any spend that would reach into the held amount. The guest can still spend the rest freely.":
    "Ön provizyon sürerken cüzdandaki koruma, bloke paradan yapılacak her harcamayı reddeder. Misafir parasının kalanını dilediği gibi harcar.",
  "Capture##noun": "Tahsilat",
  "The merchant takes what was used, once or in parts, up to the approved amount and only before the end time. The money moves from the guest's wallet to the merchant.":
    "İşletme, kullanılan tutarı tek seferde ya da parça parça tahsil eder. Onaylanan tutarı aşamaz ve süre dolmadan tahsil etmesi gerekir. Para, misafirin cüzdanından işletmeye geçer.",
  "Release##noun": "Serbest bırakma",
  "Release or expiry": "Serbest bırakma ya da süre dolması",
  "The merchant releases what is left, or the end time passes and nothing more can be captured. Either way the rest is free again in the same wallet.":
    "İşletme kalanı serbest bırakır ya da süre dolar ve artık tahsilat yapılamaz. İki durumda da misafir, cüzdanındaki kalan tutarı yeniden kullanabilir.",
  "Do I need a crypto wallet app?": "Kripto cüzdanı uygulaması gerekir mi?",
  "No. Your wallet is a smart account you open with a passkey: Face ID, Touch ID or your device PIN. There is nothing to install and no seed phrase to keep. On testnet a sponsor pays the network fees.":
    "Hayır. Cüzdanınız, geçiş anahtarıyla açtığınız bir akıllı hesaptır: Face ID, Touch ID veya cihazınızın PIN'i yeter. Uygulama kurmanız ya da kurtarma kelimeleri saklamanız gerekmez. Test ağında işlem ücretini Arrha karşılar.",
  "On the real screens": "Gerçek ekranlarla",
  "The front desk and the guest's phone, built from the app's own components. Pick a step, or let it play.":
    "Resepsiyon ekranı ve misafirin telefonu, uygulamadaki parçalarla çizildi. Bir adım seçin ya da kendi akışında izleyin.",
  "Three steps, close up": "Üç adım, yakından",
  "A hold, not a transfer": "Havale değil, ön provizyon",
  "Escrow moves the money out of the payer's wallet. A hold leaves it there and reserves it.":
    "Emanet yönteminde (escrow) para, ödeyenin cüzdanından çıkar. Ön provizyonda cüzdanda kalır, yalnızca ayrılır.",
  Escrow: "Emanet (escrow)",
  "Arrha hold": "Arrha ön provizyonu",
  "Where the money sits": "Para nerede durur?",
  "In the escrow contract, out of the payer's wallet.":
    "Emanet sözleşmesinde, ödeyenin cüzdanının dışında.",
  "In the payer's own wallet until the merchant captures it.":
    "İşletme tahsil edene kadar ödeyenin kendi cüzdanında.",
  "What keeps it reserved": "Para nasıl ayrılmış kalır?",
  "The escrow holds the funds.": "Parayı emanet sözleşmesi tutar.",
  "A guard on the wallet refuses any spend that would dip into held funds, even one the payer signs.":
    "Cüzdandaki koruma, bloke paradan yapılacak her harcamayı reddeder; ödeyen imzalamış olsa bile.",
  "What the merchant can take": "İşletme ne kadar alabilir?",
  "Up to the approved amount too, in escrows built for holds.":
    "Ön provizyon için yapılmış emanetlerde o da onaylanan tutara kadar.",
  "Up to the approved amount, never more. The rest stays free in the payer's wallet.":
    "En fazla onaylanan tutarı. Kalanı, ödeyenin cüzdanında kullanıma açık kalır.",
  "Who approves": "Kim onaylar?",
  "The payer, for every payment.": "Ödeyen, her ödemede.",
  "The payer's passkey, for every hold. There are no automatic payments.":
    "Ödeyen, her ön provizyonda kendi geçiş anahtarıyla. Otomatik ödeme yoktur.",
  "When it ends": "Ne zaman biter?",
  "At the deadline too, but someone must send a transaction to return the money.":
    "O da süre dolunca, ama paranın dönmesi için birinin işlem göndermesi gerekir.",
  "At expiry the chain refuses any capture and the money is free again, with nobody needing to act.":
    "Süre dolunca zincir her tahsilatı reddeder ve para yeniden kullanılabilir. Kimsenin bir şey yapması gerekmez.",
  "A real run on testnet": "Test ağında gerçek bir deneme",
  "{run}. The same flow with test amounts: 20 held, 5 captured, 15 released.":
    "{run}. Aynı akış, test tutarlarıyla: 20 USDC bloke edildi, 5'i tahsil edildi, 15'i serbest bırakıldı.",
  "Automated run, 24 Dec 2026, on the current contracts: a passkey wallet in Chromium, fees paid by the relay":
    "24 Aralık 2026, güncel sözleşmelerle otomatik deneme: Chromium tarayıcısında geçiş anahtarlı bir cüzdan, işlem ücretini Arrha karşıladı",
  "The passkey was Chromium's virtual authenticator. The runs with a real iPhone passkey (18 and 20 Dec) used an earlier contract deployment; they are listed in docs/testnet.md.":
    "Bu denemede Chromium'un sanal geçiş anahtarı kullanıldı. Gerçek iPhone geçiş anahtarıyla yapılan denemelerde (18 ve 20 Aralık) sözleşmelerin önceki sürümü vardı; onlar docs/testnet.md dosyasında.",
  Wallet: "Cüzdan",
  "Factory deploys the guest's passkey wallet with the guard":
    "Kurulum sözleşmesi (factory), misafirin cüzdanını koruması açık olarak kurar",
  "Guest approves 20 USDC with a passkey": "Misafir, 20 USDC'yi geçiş anahtarıyla onaylar",
  "Merchant captures 5 USDC": "İşletme 5 USDC tahsil eder",
  "Merchant releases the other 15": "İşletme kalan 15 USDC'yi serbest bırakır",
  "More recent holds are in the <ledger>ledger</ledger>; the contracts and their limits are on <safety>safety</safety>.":
    "Daha yeni ön provizyonları <ledger>Defter</ledger> sayfasında, sözleşmeleri ve sınırlamalarını <safety>Güvenlik</safety> sayfasında bulabilirsiniz.",

  /* ---------- use cases ---------- */
  "Use cases: Arrha": "Kullanım alanları: Arrha",
  "Where a hold fits: whenever the final amount is known only after the service.":
    "Ön provizyon nerede işe yarar? Kesin tutarın ancak hizmetten sonra belli olduğu her yerde.",
  "Whenever the bill comes after the service.": "Hesabın sonradan belli olduğu her yerde.",
  "With a hold, only what was used ever moves.": "Ön provizyonda yalnızca kullanılan tutar ödenir.",
  "Stay.": "Konaklama.",
  "A hotel holds 200, then takes the bill.":
    "Otel 200 USDC ön provizyon alır, çıkışta hesabı tahsil eder.",
  "Charge.##electric car": "Şarj.",
  "A charger holds the most a session could cost.":
    "İstasyon, şarjın tutabileceği en yüksek tutar için ön provizyon alır.",
  "Budget.": "Bütçe.",
  "An agent spends inside a limit you signed.":
    "Yapay zekâ ajanı, imzaladığınız limitin içinde harcar.",
  "Where it fits": "Nerelerde işe yarar",

  /* ---------- answers ---------- */
  "Straight answers: Arrha": "Sık sorulan sorular: Arrha",
  "Short answers about holds, wallets, fees, limits and the testnet beta.":
    "Ön provizyon, cüzdan, ücretler, sınırlar ve test ağındaki beta hakkında kısa yanıtlar.",
  Answers: "Yanıtlar",
  "Straight answers.": "Kısa ve net yanıtlar.",
  "Holds, wallets, fees and limits, in a few lines each.":
    "Ön provizyon, cüzdan, ücretler ve sınırlar, birkaç satırda.",
  "Ask.": "Soru.",
  "What a hold is, and what it is not.": "Ön provizyon nedir, ne değildir.",
  "Yours.": "Sizin.",
  "Plain.": "Açıkça.",
  "Testnet only. Not audited.": "Yalnızca test ağında. Bağımsız denetimi yapılmadı.",
  "Can I use it at my hotel in Türkiye?": "Türkiye'deki otelimde kullanabilir miyim?",
  "Not today. Arrha is a testnet demo that runs on test money. Under the Central Bank regulation of 2021, crypto assets may not be used in payments in Türkiye, directly or indirectly, so Arrha is not offered as a payment service here. We would like to hear how hotels and rental firms handle deposits today: write to hello@arrha.app. This is not legal advice.":
    "Şu anda hayır. Arrha, test ağında test parasıyla çalışan bir demodur. Merkez Bankası'nın 2021 tarihli yönetmeliğine göre kripto varlıklar Türkiye'de ödemelerde doğrudan ya da dolaylı olarak kullanılamaz. Bu yüzden Arrha burada bir ödeme hizmeti olarak sunulmuyor. Yine de otellerin ve araç kiralama firmalarının bugün depozitoyu nasıl yönettiğini öğrenmek isteriz: hello@arrha.app adresine yazabilirsiniz. Bu yanıt hukuki görüş değildir.",

  /* ---------- ledger ---------- */
  "Ledger: Arrha": "Defter: Arrha",
  "Recent holds, captures and releases made through Arrha on Stellar testnet.":
    "Arrha ile Stellar test ağında yapılan son ön provizyonlar, tahsilatlar ve serbest bırakmalar.",
  "Every recent hold, newest first.": "Son ön provizyonlar, yeniden eskiye.",
  "Holds, captures and releases on Stellar testnet. Test funds only.":
    "Stellar test ağındaki ön provizyonlar, tahsilatlar ve serbest bırakmalar. Yalnızca test parası.",
  "On chain.": "Zincirde.",
  "Every hold is a public testnet record.":
    "Her ön provizyon, test ağında herkese açık bir kayıttır.",
  "Read.": "Okuyun.",
  "Holds, captures and releases, newest first.":
    "Ön provizyonlar, tahsilatlar ve serbest bırakmalar; yeniden eskiye.",
  "Test.": "Deneme.",
  "Test funds only.": "Yalnızca test parası.",
  "Recent events": "Son kayıtlar",
  "How to read it": "Kayıtlar nasıl okunur?",
  "<b>Hold</b>: a payer approved an amount for one merchant until an end time. Nothing moved.":
    "<b>Ön provizyon</b>: Ödeyen, tek bir işletme için bir tutarı belirli bir zamana kadar onayladı. Para cüzdanından çıkmadı.",
  "<b>Capture</b>: the merchant took part or all of it; the row says what is still held.":
    "<b>Tahsilat</b>: İşletme tutarın bir kısmını ya da tamamını aldı. Satırda hâlâ bloke olan tutar da yazar.",
  "<b>Release</b>: the merchant freed the rest before the end. A hold that simply runs out has no event: after its end the chain refuses any capture.":
    "<b>Serbest bırakma</b>: İşletme kalanı süre dolmadan serbest bıraktı. Süresi kendiliğinden dolan ön provizyon için ayrı bir kayıt oluşmaz; süre dolunca zincir her tahsilatı reddeder.",
  "Source: events of the Arrha policy contract <a>{id}</a>, read through the public testnet RPC and cached for a minute. The RPC keeps about seven days of events, so older holds are on stellar.expert only. Anyone can create hold records with a wallet of their own; a merchant checks a hold on chain before trusting it (see safety).":
    "Kaynak: Arrha'nın kural sözleşmesindeki (policy) kayıtlar, <a>{id}</a>. Test ağının herkese açık RPC sunucusundan okunur ve bir dakika önbellekte tutulur. Bu sunucu yaklaşık yedi günlük kaydı saklar; daha eskileri yalnızca stellar.expert'te görünür. Herkes kendi cüzdanıyla ön provizyon kaydı oluşturabilir; bu yüzden işletme, bir ön provizyona güvenmeden önce onu zincir üzerinde doğrular (Güvenlik sayfasına bakın).",

  /* ---------- safety ---------- */
  "Safety: Arrha": "Güvenlik: Arrha",
  "Arrha's contracts on Stellar testnet, read live: IDs, wasm hashes, the rules they enforce and the known limits.":
    "Arrha'nın Stellar test ağındaki sözleşmeleri, canlı okunur: sözleşme numaraları, wasm özetleri, uyguladıkları kurallar ve bilinen sınırlamalar.",
  "What the chain enforces, and what it does not.": "Zincir neyi güvenceye alır, neyi almaz?",
  "Read live from Stellar testnet. Check any of it on stellar.expert.":
    "Bilgiler Stellar test ağından canlı okunur. Hepsini stellar.expert'te kontrol edebilirsiniz.",
  "No charge above what you approved.": "Onayladığınızdan fazlası tahsil edilemez.",
  "Never late.": "Sonrası yok.",
  "No charge after the end time.": "Süre dolunca tahsilat yapılamaz.",
  "Only you.": "Sadece siz.",
  "Only your passkey opens a hold.": "Ön provizyonu yalnızca sizin geçiş anahtarınız başlatır.",
  "Checks the contract makes, every time.": "Sözleşme her seferinde kontrol eder.",
  "Whatever the app, the merchant or the payer tries.":
    "Uygulama, işletme ya da ödeyen ne denerse denesin.",
  "The contracts, read now": "Sözleşmelerin şu anki durumu",
  "The deployed code is identified by its wasm hash. If the hash on testnet matches the one built from the repository, the rules below are the code that runs.":
    "Yayındaki kodu wasm özeti (hash) tanıtır. Test ağındaki özet, bu depodan derlenen kodun özetiyle aynıysa çalışan kod aşağıdaki kuralları uygulayan koddur.",
  "{name} {id} on stellar.expert, opens in a new tab":
    "{name}, {id}: stellar.expert'te aç, yeni sekmede açılır",
  "{name} contract": "{name} sözleşmesi",
  "Guard and hold rules on every Arrha wallet":
    "Her Arrha cüzdanındaki koruma ve ön provizyon kuralları",
  "Deploys passkey wallets with the guard installed":
    "Geçiş anahtarlı cüzdanları, koruması açık olarak kurar",
  "Wasm on testnet: {hash}": "Test ağındaki wasm: {hash}",
  "not read just now": "şu anda okunamadı",
  "Matches the wasm this repository builds": "Bu depodan derlenen wasm ile aynı",
  "Does not match {hash}… from the repository": "Depodaki {hash}… ile aynı değil",
  "Testnet did not answer just now. Check the ID on stellar.expert.":
    "Test ağı şu anda yanıt vermiyor. Sözleşme numarasını stellar.expert'te kontrol edin.",
  "Read from Stellar testnet at ledger {ledger}.":
    "Stellar test ağından okundu, ledger no: {ledger}.",
  "What each rule checks": "Her kural neyi kontrol eder?",
  Rule: "Kural",
  "What the contract checks": "Sözleşme neyi kontrol eder",
  "Never more than approved": "Onaylanandan fazlası alınamaz",
  "Every capture is checked against the hold's approved amount minus what was already captured. On a 200 hold with 140 already captured, a capture of 61 more (201 of the 200) is refused.":
    "Her tahsilat, onaylanan tutardan geriye kalanla karşılaştırılır. 200 USDC'lik ön provizyonun 140'ı tahsil edildiyse 61 daha alınamaz: toplam 201 olur ve sözleşme reddeder.",
  "Nothing after the end": "Süre dolunca tahsilat yok",
  "Each hold stores its last ledger. After it, capture fails and the held amount counts as free again, without anyone acting.":
    "Her ön provizyonda geçerli olduğu son ledger (ağın yaklaşık 5 saniyede bir kapanan kaydı) yazılıdır. Ondan sonra tahsilat yapılamaz; bloke tutar, kimse bir şey yapmadan yeniden kullanılabilir.",
  "Only its own merchant": "Yalnızca o işletme",
  "A hold names one merchant address. Only that address can capture or release it; any other signer is refused.":
    "Ön provizyonda tek bir işletmenin adresi yazar. Yalnızca o adres tahsil edebilir ya da serbest bırakabilir; başkasının imzası reddedilir.",
  "Held money stays put": "Bloke para yerinde durur",
  "The wallet's guard refuses any spend, even one the payer signs, that would leave less than the held total. While anything is held, spending goes through the wallet's own execute call.":
    "Cüzdandaki koruma, bakiyeyi bloke toplamın altına düşürecek her harcamayı reddeder; ödeyen imzalamış olsa bile. Bloke tutar varken harcamalar cüzdanın kendi execute çağrısından geçer.",
  "Only the payer opens a hold": "Ön provizyonu yalnızca ödeyen başlatır",
  "A new hold needs every signer of the payer's main rule (the passkey), at most 31 days, at most 14 holds per wallet, and enough free balance.":
    "Yeni bir ön provizyon için ödeyenin ana kuralındaki tüm imzalar (geçiş anahtarı) ve yeterli kullanılabilir bakiye gerekir. Süre en fazla 31 gündür, bir cüzdanda en fazla 14 ön provizyon olabilir.",
  "The guard cannot be taken off": "Koruma kaldırılamaz",
  "The guard rule and its policy refuse to be removed, and the wallet cannot be upgraded. A merchant also checks that the wallet came from the Arrha factory.":
    "Koruma kuralı ve bağlı olduğu kural sözleşmesi (policy) kaldırılamaz, cüzdanın kodu da değiştirilemez. İşletme ayrıca cüzdanı Arrha'nın kurulum sözleşmesinin (factory) kurduğunu kontrol eder.",
  "Who can change what": "Kim neyi değiştirebilir?",
  "Can:": "Yapabilir:",
  "Cannot:": "Yapamaz:",
  "The payer (passkey)": "Ödeyen (geçiş anahtarı)",
  "Approve a hold, spend free money, delete a closed hold rule.":
    "Ön provizyonu onaylar, kullanılabilir parasını harcar, kapanmış ön provizyonun kuralını siler.",
  "Spend held money, remove the guard, approve allowances.":
    "Bloke parayı harcayamaz, korumayı kaldıramaz, başkasına harcama izni veremez.",
  "The merchant (its key)": "İşletme (kendi anahtarı)",
  "Capture up to the approved amount before the end, release the rest.":
    "Süre dolmadan, onaylanan tutara kadar tahsil eder; kalanı serbest bırakır.",
  "Capture after the end, capture more, touch any other hold or money.":
    "Süre dolduktan sonra ya da onaylanandan fazla tahsil edemez; başka bir ön provizyona ya da paraya dokunamaz.",
  "The fee sponsor (Arrha's relay)": "İşlem ücretini ödeyen (Arrha'nın relay sunucusu)",
  "Pay network fees for expected Arrha calls, within a fee ceiling and rate limits.":
    "Beklenen Arrha işlemlerinin ücretini, ücret tavanı ve istek sınırları içinde öder.",
  "Sign for the payer or the merchant, or move anyone's money.":
    "Ödeyenin ya da işletmenin yerine imza atamaz, kimsenin parasını gönderemez.",
  "The Arrha team": "Arrha ekibi",
  "Run this website, the relay and the faucet; deploy new contracts.":
    "Bu siteyi, relay sunucusunu ve test USDC servisini işletir; yeni sözleşme yayımlar.",
  "Change the deployed contracts: they have no admin and no upgrade path. A new version means a new contract ID.":
    "Yayındaki sözleşmeleri değiştiremez: yöneticileri yoktur, güncellenemezler. Yeni sürüm, yeni bir sözleşme numarası demektir.",
  "Testnet only, with test USDC. There is no mainnet deployment and no real money.":
    "Yalnızca test ağında, test USDC ile çalışır. Ana ağda yayında değildir, gerçek para yoktur.",
  "Not audited. The contracts have unit and adversarial tests and internal reviews, not a professional audit.":
    "Bağımsız denetimi yapılmadı. Sözleşmelerin birim testleri ve saldırı testleri var, kendi içimizde de incelendiler; ama profesyonel bir güvenlik denetiminden geçmediler.",
  "The guard protects only wallets made by the Arrha factory; a merchant must check that, which the SDK's verifyHold does.":
    "Koruma yalnızca Arrha'nın kurulum sözleşmesiyle açılan cüzdanlarda geçerlidir. İşletmenin bunu kontrol etmesi gerekir; SDK'deki verifyHold bunu yapar.",
  "While anything is held, the wallet spends only through its execute call; a direct token transfer is refused.":
    "Bloke tutar varken cüzdandan yalnızca cüzdanın kendi execute çağrısıyla harcama yapılır; doğrudan token transferi reddedilir.",
  "The token issuer can freeze a balance (Circle can, for USDC). A capture then fails, and verifyHold does not check for a freeze yet. Taking money back (clawback) is off for Circle's USDC today, but an issuer can turn it on for new balances. Arrha cannot prevent either.":
    "Token'ı çıkaran kurum bir bakiyeyi dondurabilir (USDC'de bunu Circle yapabilir). O zaman tahsilat başarısız olur ve verifyHold bunu henüz kontrol etmez. Parayı geri çekme yetkisi (clawback) Circle'ın USDC'sinde bugün kapalı, ama kurum bunu yeni bakiyeler için açabilir. Arrha ikisini de önleyemez.",
  "A wallet with two passkeys on its main rule needs both for every payer action; a one-of-several design is not built.":
    "Ana kuralında iki geçiş anahtarı olan bir cüzdanda, ödeyenin her işlemi için ikisi de gerekir. Birinin yettiği bir seçenek henüz yok.",
  "The beta gate is access control for a testnet beta, not a security boundary for funds: every money movement is still signed by the payer's passkey and checked on chain.":
    "Beta kodu yalnızca test ağındaki betaya kimin gireceğini belirler, paranın güvenliği ona bağlı değildir. Her para hareketi yine ödeyenin geçiş anahtarıyla imzalanır ve zincir üzerinde kontrol edilir.",
  "The complete list, kept current with the build, is <limits>docs/LIMITATIONS.md</limits>; the threat model is <threats>docs/threat-model.md</threats>. Questions about a limit are welcome through the <beta>beta</beta>.":
    "Güncel tam liste <limits>docs/LIMITATIONS.md</limits> dosyasında, tehdit modeli <threats>docs/threat-model.md</threats> dosyasında (ikisi de İngilizce). Bir sınırlamayla ilgili sorunuz varsa <beta>beta</beta> üzerinden sorabilirsiniz.",

  /* ---------- developers ---------- */
  "Developers: Arrha": "Geliştiriciler: Arrha",
  "Integrate Arrha holds: the TypeScript SDK, the contract interface and the fee sponsor rules.":
    "Arrha ön provizyonlarını entegre edin: TypeScript SDK, sözleşme arayüzü ve işlem ücreti kuralları.",
  "Verify, capture, release.": "Doğrula, tahsil et, serbest bırak.",
  "A small TypeScript SDK for the merchant. Nothing to build for the customer.":
    "İşletme için küçük bir TypeScript SDK. Müşteri tarafında geliştirilecek bir şey yok.",
  "Verify.": "Doğrula.",
  "Check the hold before you hand over the key.":
    "Anahtarı teslim etmeden önce ön provizyonu doğrulayın.",
  "Capture.": "Tahsil et.",
  "Take what was used, never more.": "Kullanılan kadarını alın, fazlasını değil.",
  "Free the rest at once.": "Kalanı hemen serbest bırakın.",
  "In three calls": "Üç çağrıyla",
  Quickstart: "Hızlı başlangıç",
  "The SDK lives in this repository as <c>packages/sdk</c> (<c>@arrha/sdk</c>, not yet on npm). It builds calls as base64 XDR; your own key or signer signs them.":
    "SDK bu depoda, <c>packages/sdk</c> klasöründe (<c>@arrha/sdk</c>, henüz npm'de değil). Çağrıları base64 XDR olarak hazırlar; siz kendi anahtarınızla ya da imzalayıcınızla imzalarsınız.",
  "<c>verifyHold</c> runs seven on-chain checks: the wallet came from the Arrha factory and runs the expected code, the guard is on its main rule, the wallet has no rules besides the guard and Arrha holds, the hold rule names only you and only the Arrha policy, the policy's record matches it and is still open, the hold has time left and every read is from nearly the same ledger, and the balance covers everything held.":
    "<c>verifyHold</c> zincir üzerinde yedi kontrol yapar: cüzdanı Arrha'nın kurulum sözleşmesi kurmuş ve beklenen kod çalışıyor, koruma ana kuralda duruyor, cüzdanda koruma ve Arrha ön provizyonları dışında kural yok, ön provizyon kuralında yalnızca siz ve yalnızca Arrha'nın kural sözleşmesi (policy) var, sözleşmedeki kayıt bu kuralla eşleşiyor ve hâlâ açık, sürenin dolmasına yeterli zaman var ve tüm okumalar neredeyse aynı ledger'dan, bakiye bloke tutarların tamamını karşılıyor.",
  "For a hotel system or a payment provider, start with <c>ArrhaMerchant</c>: it requests, checks, captures and releases holds by your own booking id. With one durable store, its retries do not capture twice. It has run once on testnet, on 24 December 2026. The <a>SDK guide</a> shows it; the calls below are the level under it.":
    "Otel sistemi ya da ödeme sağlayıcısıysanız <c>ArrhaMerchant</c> ile başlayın: ön provizyonu kendi rezervasyon numaranızla ister, doğrular, tahsil eder ve serbest bırakır. Tek ve kalıcı bir kayıt deposuyla, tekrar denemeler ikinci kez tahsilat yapmaz. Test ağında bir kez, 24 Aralık 2026'da çalıştırıldı. Kullanımı <a>SDK kılavuzunda</a> (İngilizce); aşağıdaki çağrılar bir alt düzeydir.",
  "Contract interface": "Sözleşme arayüzü",
  "The policy (<c>arrha-policy</c>) is attached to each wallet as a rule; captures go through the wallet's hold rule as a token transfer signed by the merchant, and the policy checks the amount and the end time.":
    "Kural sözleşmesi (<c>arrha-policy</c>) her cüzdana bir kural olarak bağlanır. Tahsilat, işletmenin imzaladığı bir token transferidir ve cüzdanın ön provizyon kuralından geçer; kural sözleşmesi tutarı ve bitiş zamanını kontrol eder.",
  Call: "Çağrı",
  Who: "Kim",
  "What it does": "Ne yapar",
  "The hold's merchant": "Ön provizyonun işletmesi",
  "Voids what is left of an active hold. Emits hold_released.":
    "Etkin bir ön provizyondan kalanı serbest bırakır. hold_released olayını yayımlar.",
  "Anyone (read)": "Herkes (okuma)",
  "The stored hold, any status. Self-reported by the account: verify before trusting.":
    "Kayıtlı ön provizyon, durumu ne olursa olsun. Bilgiyi hesabın kendisi bildirir: güvenmeden önce doğrulayın.",
  "Every hold record of a wallet, closed ones included.":
    "Bir cüzdanın tüm ön provizyon kayıtları, kapananlar dahil.",
  "What the guard keeps reserved right now.": "Korumanın şu anda bloke tuttuğu toplam tutar.",
  "The token the wallet's guard protects.": "Cüzdandaki korumanın koruduğu token.",
  "True only for wallets the Arrha factory deployed with the guard installed.":
    "Yalnızca Arrha'nın kurulum sözleşmesinin korumayla kurduğu cüzdanlar için true döner.",
  "Anyone (the relay sponsors it)": "Herkes (ücreti relay öder)",
  "Deploys a passkey wallet with the guard as its first, permanent rule.":
    "Geçiş anahtarlı bir cüzdan kurar; koruma, ilk ve kalıcı kuralıdır.",
  Events: "Olaylar",
  'Every topic starts with <c>"arrha"</c> and the event name, so a merchant can follow its holds without reading storage. The <a>ledger</a> page reads exactly these.':
    'Her olayın topic alanı <c>"arrha"</c> ve olay adıyla başlar; işletme, sözleşmenin deposunu okumadan kendi ön provizyonlarını izleyebilir. <a>Defter</a> sayfası da bu olayları okur.',
  Event: "Olay",
  Indexed: "İndekslenen",
  Data: "Veri",
  "Relay and fee sponsor": "Relay ve işlem ücreti",
  "On testnet, Arrha's relay pays network fees so a guest needs no XLM. It is fail-closed:":
    "Test ağında işlem ücretlerini Arrha'nın relay sunucusu öder; misafirin XLM'e ihtiyacı olmaz. Relay, tanımadığı her şeyi reddeder:",
  "It signs only expected Arrha calls: a factory wallet deployment, a hold rule of at most 31 days, a capture or release through the hold rule, a spend through the wallet. Anything else is refused with <c>CONTRACT_UNKNOWN</c>.":
    "Yalnızca beklenen Arrha çağrılarını imzalar: kurulum sözleşmesiyle cüzdan açma, en fazla 31 günlük ön provizyon kuralı, bu kuraldan geçen tahsilat ya da serbest bırakma, cüzdan üzerinden harcama. Geri kalan her şeyi <c>CONTRACT_UNKNOWN</c> ile reddeder.",
  "Each action has a fee ceiling; a call above it is refused with <c>FEE_OVER_CEILING</c>.":
    "Her işlemin bir ücret tavanı vardır; tavanı aşan çağrı <c>FEE_OVER_CEILING</c> ile reddedilir.",
  "It is rate limited per wallet, per address and per day (<c>RATE_LIMITED</c>).":
    "İstek sayısı cüzdan, adres ve gün başına sınırlıdır (<c>RATE_LIMITED</c>).",
  "It never signs for the payer or the merchant: it only pays the fee.":
    "Ödeyenin ya da işletmenin yerine asla imza atmaz; yalnızca ücreti öder.",
  "Source and tests: <sdk>packages/sdk</sdk>, <relay>packages/relay</relay>, <contracts>contracts</contracts>.":
    "Kaynak kod ve testler: <sdk>packages/sdk</sdk>, <relay>packages/relay</relay>, <contracts>contracts</contracts>.",

  /* ---------- roadmap ---------- */
  "Roadmap: Arrha": "Yol haritası: Arrha",
  "What Arrha has built on testnet, and what comes next in 2027.":
    "Arrha'nın test ağında hazır olan parçaları ve 2027 planı.",
  "Built, next, and later.": "Hazır olanlar, sıradakiler, sonrası.",
  "Started on 14 December 2026. What exists today, and what does not yet.":
    "14 Aralık 2026'da başladı. Bugün neler var, neler henüz yok.",
  "Built.": "Hazır.",
  "What exists today.": "Bugün var olanlar.",
  "Next.": "Sırada.",
  "What comes next.": "Sırada olanlar.",
  "Later.": "Sonra.",
  "What does not exist yet.": "Henüz olmayanlar.",
  "Roadmap items": "Yol haritası maddeleri",
  Built: "Hazır",
  "Next##roadmap": "Sırada",
  Later: "Sonra",
  "Hold policy and wallet factory on testnet":
    "Test ağında kural sözleşmesi (policy) ve kurulum sözleşmesi (factory)",
  "Authorize, capture, release and expiry, enforced by a Soroban policy on passkey smart wallets, with adversarial tests. No admin and no upgrade path.":
    "Geçiş anahtarlı akıllı cüzdanlarda onayı, tahsilatı, serbest bırakmayı ve süre dolmasını bir Soroban sözleşmesi uygular. Saldırı testleri var. Yöneticisi yok, güncellenemez.",
  "Merchant SDK": "İşletme SDK'si",
  "ArrhaMerchant handles holds by the merchant's own booking id. Under it: verifyHold, capture and release builders and an event feed. All have run on testnet.":
    "ArrhaMerchant, ön provizyonları işletmenin kendi rezervasyon numarasıyla yönetir. Altında verifyHold, tahsilat ve serbest bırakma çağrıları ve olay akışı var. Hepsi test ağında çalıştırıldı.",
  "Merchant console and guest wallet": "İşletme paneli ve misafir cüzdanı",
  "A front desk that requests, captures and releases, and a passkey wallet that approves holds, with fee sponsorship on testnet.":
    "Resepsiyon ekranı ön provizyon ister, tahsil eder ve kalanı serbest bırakır; misafir geçiş anahtarlı cüzdanıyla onaylar. Test ağında işlem ücretini Arrha karşılar.",
  "Professional audit": "Profesyonel güvenlik denetimi",
  "Before any mainnet deployment. Until then Arrha stays on testnet with test USDC.":
    "Ana ağda yayımlanmadan önce yapılacak. O zamana kadar Arrha test ağında, test USDC ile kalır.",
  "Pilot merchants": "Pilot işletmeler",
  "Hotels, charging operators and AI agent platforms trying holds on testnet with their own flows.":
    "Oteller, şarj operatörleri ve yapay zekâ ajanı platformları, ön provizyonu test ağında kendi iş akışlarıyla deneyecek.",
  "SDK on npm and hosted docs": "SDK npm'de, belgeler çevrimiçi",
  "Today the SDK is used from this repository.": "SDK bugün bu depodan kullanılıyor.",
  "Several devices per wallet": "Bir cüzdanda birden çok cihaz",
  "Today every signer on the wallet's main rule must sign; a one-of-several design is not built.":
    "Bugün cüzdanın ana kuralındaki herkesin imzası gerekiyor. Birinin yettiği bir seçenek henüz yok.",
  Mainnet: "Ana ağ",
  "Only after the audit, with real USDC, and with the same rule: every hold approved by the payer's own passkey.":
    "Ancak denetimden sonra, gerçek USDC ile ve aynı kuralla: ödeyen, her ön provizyonu kendi geçiş anahtarıyla onaylar.",

  /* ---------- privacy ---------- */
  "This page is a translation. If it differs from the English text, the English text is the binding one.":
    "Bu sayfa bir çeviridir. İngilizce metinle arasında fark olursa İngilizce metin geçerlidir.",
  "Privacy: Arrha": "Gizlilik: Arrha",
  "What the Arrha testnet beta keeps, where, and for how long.":
    "Arrha'nın test ağındaki betası neyi, nerede ve ne kadar süreyle saklar?",
  "What this beta keeps about you.": "Bu beta hakkınızda neleri saklar?",
  "A testnet prototype from a small team in Istanbul, Türkiye.":
    "İstanbul'daki küçük bir ekibin test ağında çalışan prototipi.",
  "What stays in your own browser.": "Kendi tarayıcınızda kalanlar.",
  "Public.": "Görünen.",
  "What the blockchain makes public.": "Blokzincirde herkesin görebildikleri.",
  "Kept.": "Saklanan.",
  "What our server keeps, and why.": "Sunucumuzun sakladıkları ve nedeni.",
  "In your own browser": "Kendi tarayıcınızda",
  "Your passkey stays on your device. We never see it, and it never leaves the device.":
    "Geçiş anahtarınız cihazınızda kalır, oradan hiç çıkmaz. Biz onu hiçbir zaman görmeyiz.",
  "This site keeps your wallet's address and the holds you have seen in your browser's storage. Clearing the site's data removes them. The front desk's testnet merchant key is kept for that tab only and is gone when you close it.":
    "Bu site, cüzdan adresinizi ve gördüğünüz ön provizyonları tarayıcınızda saklar. Site verilerini silerseniz onlar da silinir. Resepsiyon ekranının test ağındaki işletme anahtarı yalnızca o sekmede tutulur; sekmeyi kapatınca silinir.",
  "Your theme choice (night or dawn) is kept the same way.":
    "Tema seçiminiz de (gece ya da şafak) aynı şekilde saklanır.",
  "With a beta code, a cookie named <c>arrha_beta</c> remembers that you are in the beta for up to 30 days. It holds no personal data.":
    "Beta kodu kullandıysanız <c>arrha_beta</c> adlı bir çerez, betada olduğunuzu en fazla 30 gün hatırlar. İçinde kişisel veri yoktur.",
  "On the blockchain": "Blokzincirde",
  "Holds, captures and releases are Stellar testnet transactions. They are public by nature: anyone can see a wallet address and its amounts on an explorer. They contain no name or email.":
    "Ön provizyon, tahsilat ve serbest bırakma, Stellar test ağında birer işlemdir. Blokzincir işlemleri herkese açıktır: bir cüzdanın adresini ve tutarlarını herkes blok gezgininde görebilir. İçlerinde ad ya da e-posta yoktur.",
  "On our server": "Sunucumuzda",
  "The fee sponsor records wallet addresses it sponsored and counts requests to apply its rate limits.":
    "İşlem ücretlerini ödeyen sunucumuz, ücretini karşıladığı cüzdanların adreslerini kaydeder ve istek sınırlarını uygulamak için istekleri sayar.",
  "The web server keeps short technical logs (address, time, page) to keep the site secure, without query strings, for at most 14 days.":
    "Web sunucusu, siteyi güvende tutmak için kısa teknik kayıtlar (adres, saat, sayfa) tutar. Sorgu parametreleri kaydedilmez; kayıtlar en fazla 14 gün saklanır.",
  "No analytics, no trackers, no third-party scripts or fonts.":
    "Analiz aracı, izleyici, üçüncü taraf betiği ya da yazı tipi yok.",
  "The beta list": "Beta listesi",
  "If you ask for a beta code we store your email address, the time and the notice you agreed to, only to send you a code and one launch notice. The full notice, with your rights and how to have your email deleted, is at <a>arrha.app/privacy</a>.":
    "Beta kodu isterseniz e-posta adresinizi, istek zamanını ve onayladığınız gizlilik bildirimini saklarız. Bunları yalnızca size kod ve tek bir açılış duyurusu göndermek için kullanırız. Haklarınızı ve e-postanızı nasıl sildireceğinizi anlatan tam bildirim: <a>arrha.app/privacy</a>.",

  /* ---------- terms ---------- */
  "Terms: Arrha": "Koşullar: Arrha",
  "The terms of the Arrha testnet beta.": "Arrha'nın test ağındaki betasının koşulları.",
  "A testnet beta, on these terms.": "Test ağındaki betanın koşulları.",
  "Using this site means accepting the points below.":
    "Bu siteyi kullanarak aşağıdaki maddeleri kabul etmiş olursunuz.",
  "Testnet.": "Test ağı.",
  "What this is: a testnet beta.": "Arrha şu an test ağında bir betadır.",
  "Fair.": "Adil.",
  "What we ask of you.": "Sizden istediklerimiz.",
  "As is.": "Olduğu gibi.",
  "No warranty.": "Garanti yok.",
  "What this is": "Arrha nedir?",
  "A prototype on Stellar testnet. Test USDC has no value, and nothing here moves real money.":
    "Stellar test ağında bir prototiptir. Test USDC'nin değeri yoktur; burada hiçbir işlem gerçek para hareket ettirmez.",
  "It is not audited and may change, break or be reset at any time, including the contracts, the wallets made here and their balances.":
    "Bağımsız denetimi yapılmamıştır. Her an değişebilir, bozulabilir ya da sıfırlanabilir; sözleşmeler, burada açılan cüzdanlar ve bakiyeleri de buna dahildir.",
  "It is not a bank, a payment service or financial advice.":
    "Banka ya da ödeme hizmeti değildir, finansal tavsiye vermez.",
  "What we ask of you": "Sizden istediklerimiz",
  "Use testnet funds only. Never send real assets to an address shown here.":
    "Yalnızca test parası kullanın. Burada gösterilen adreslere asla gerçek varlık göndermeyin.",
  "Do not try to overload the fee sponsor or the faucet, or to get around the beta gate. Report a weakness to us instead; we are glad to hear it.":
    "İşlem ücretini ödeyen sunucuyu ve test USDC servisini aşırı yüklemeye, beta kodu istenen girişi aşmaya çalışmayın. Bir açık bulursanız bize bildirin, memnun oluruz.",
  "Keep your beta code to yourself.": "Beta kodunuzu başkasıyla paylaşmayın.",
  "No warranty": "Garanti yok",
  "The beta is provided as it is, without any warranty. To the extent the law allows, we are not liable for any loss from using it. The source code is published under the Apache License 2.0, which has its own terms.":
    "Beta olduğu gibi, hiçbir garanti verilmeden sunulur. Yasaların izin verdiği ölçüde, kullanımından doğan zararlardan sorumlu değiliz. Kaynak kod Apache License 2.0 ile yayımlanır; o lisansın kendi koşulları vardır.",
  Names: "Adlar",
  "Arrha is built on Stellar. It is not made, endorsed or operated by the Stellar Development Foundation or by Circle.":
    "Arrha, Stellar üzerinde geliştirildi. Stellar Development Foundation'ın ya da Circle'ın ürünü değildir; bu kurumlar Arrha'yı onaylamaz ve işletmez.",

  /* ---------- brand ---------- */
  "Brand: Arrha": "Marka: Arrha",
  "The Arrha wordmark, colours, type and how to use them.":
    "Arrha'nın yazı logosu, renkleri, yazı tipi ve nasıl kullanılacakları.",
  "Yellow on black.": "Siyah üstüne sarı.",
  "Arrha is Roman earnest money: a pledge given before the final price is known.":
    "Arrha, Roma hukukunda pey akçesidir: kesin fiyat belli olmadan verilen güvence.",
  "Arrha.": "Arrha.",
  "Roman earnest money: a pledge before the price.":
    "Roma'nın pey akçesi: fiyattan önce verilen güvence.",
  "Night.": "Gece.",
  "Near black, the default theme.": "Siyaha yakın, varsayılan tema.",
  "Dawn.": "Şafak.",
  "Black on paper, the day theme.": "Kâğıt üstüne siyah, gündüz teması.",
  Wordmark: "Yazı logosu",
  "Always written Arrha, with a capital A, followed by a yellow full stop.":
    "Her zaman büyük A ile Arrha yazılır, ardından sarı bir nokta gelir.",
  "The dot is the only colour in the wordmark. No gradient, no outline, no effects.":
    "Yazı logosundaki tek renk noktadır. Renk geçişi, dış çizgi ve efekt kullanılmaz.",
  "Set in the system sans at weight 800, tracking -0.03em.":
    "Sistemin serifsiz yazı tipiyle, 800 kalınlıkta ve -0.03em harf aralığıyla dizilir.",
  Colour: "Renk",
  "Night (default)": "Gece (varsayılan)",
  Dawn: "Şafak",
  Background: "Arka plan",
  Surface: "Yüzey",
  Text: "Metin",
  Muted: "Soluk metin",
  "Arrha yellow": "Arrha sarısı",
  Success: "Başarı",
  Danger: "Hata",
  "Gold ink": "Koyu altın",
  "Arrha yellow fill": "Arrha sarısı dolgu",
  "Success ink": "Koyu yeşil (başarı)",
  "One colour marks the thing to act on: the Arrha yellow. A solid yellow fill is a button, with black text on it; yellow on a tint is money that is held. At dawn yellow text turns to a gold ink, and the fill stays yellow. Green means confirmed on chain, red means it did not go through. Everything else is black, white and grey. Every text colour passes WCAG AA in both themes.":
    "Dokunulacak yeri tek bir renk gösterir: Arrha sarısı. Düz sarı dolgu, üstünde siyah yazı olan bir düğmedir; açık tonlu zemindeki sarı, bloke paradır. Şafak temasında sarı yazı koyu altına döner, dolgu sarı kalır. Yeşil, işlemin zincir üzerinde doğrulandığını; kırmızı, gerçekleşmediğini gösterir. Geri kalan her şey siyah, beyaz ve gridir. Tüm metin renkleri iki temada da WCAG AA ölçütünü karşılar.",
  Type: "Yazı tipi",
  "The system sans for words and a monospace face for amounts, addresses and hashes, with tabular figures so changing numbers never jump. No web fonts are loaded from anyone else's servers.":
    "Metinde sistemin serifsiz yazı tipi, tutar, adres ve işlem özetlerinde ise eş aralıklı bir yazı tipi kullanılır. Rakamların genişliği eşittir; sayı değişirken yerinden oynamaz. Başkasının sunucusundan yazı tipi yüklenmez.",
  "Using the name": "Adın kullanımı",
  'Say "Built on Stellar". Do not use the Stellar logo or suggest that Arrha is made or endorsed by the Stellar Development Foundation.':
    '"Stellar üzerinde geliştirildi" deyin. Stellar logosunu kullanmayın; Arrha\'nın Stellar Development Foundation tarafından yapıldığı ya da onaylandığı izlenimini vermeyin.',
  "Say testnet and test USDC wherever money appears. Arrha is not audited.":
    "Paradan söz ederken test ağı ve test USDC olduğunu belirtin. Arrha'nın bağımsız denetimi yapılmadı.",
  "Describe holds as reserving and capturing money, never as a way to make money.":
    "Ön provizyonu parayı ayırma ve tahsil etme olarak anlatın, asla para kazanma yolu olarak değil.",
};

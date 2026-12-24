import type { Dictionary } from "../translate.ts";

/** The guest wallet: read by a hotel guest who has never used such a wallet. */
export const wallet: Dictionary = {
  "Arrha: guest wallet": "Arrha: misafir cüzdanı",
  "Your wallet": "Cüzdanınız",

  // The request and the approval sheet
  "{merchant} asks to hold {amount} until {until}.":
    "{merchant}, {amount} tutarında ön provizyon istiyor. Bitiş: {until}.",
  "asks you to hold<amount>{amount}</amount>": "ön provizyon istiyor<amount>{amount}</amount>",
  "Asks you to hold up to <amount>{amount}</amount>":
    "Ön provizyon istiyor: en fazla <amount>{amount}</amount>",
  "Your wallet after you approve": "Onayladıktan sonra cüzdanınız",
  "They can take": "İşletmenin alabileceği",
  Until: "Bitiş",
  Reference: "Referans",
  "Exact amount": "Tam tutar",
  "{amount} test USDC on Stellar testnet": "{amount} test USDC, Stellar testnet (test ağı)",
  "{amount} USDC (offline demo)": "{amount} USDC (çevrimdışı demo)",
  "Pays to": "Ödemenin gideceği adres",
  "The name comes from the link and is not verified. Check this address with the merchant.":
    "Bu ad bağlantıdan geliyor, doğrulanmadı. Adresi işletmeye sorup teyit edin.",
  "Up to": "En fazla",
  "Up to {amount}": "En fazla {amount}",
  "{end}, or a little earlier": "{end} (biraz daha erken bitebilir)",
  "The money stays in your wallet until the merchant takes some of it. Whatever they do not take is free again when they release it or the hold ends. The network keeps its own clock, so the hold can end a few seconds early.":
    "İşletme tahsilat yapana kadar paranız cüzdanınızda kalır. Tahsil edilmeyen kısım, işletme serbest bıraktığında ya da süre dolduğunda yeniden kullanılabilir. Ağ kendi saatine göre çalışır, bu yüzden süre birkaç saniye erken dolabilir.",
  "The money stays in your wallet until the merchant takes some of it. Whatever they do not take is free again when they release it or the hold ends.":
    "İşletme tahsilat yapana kadar paranız cüzdanınızda kalır. Tahsil edilmeyen kısım, işletme serbest bıraktığında ya da süre dolduğunda yeniden kullanılabilir.",
  "Like a card hold. Nothing is taken now. The merchant sets the final amount, never above the limit.":
    "Karttan alınan ön provizyon gibi. Şimdi para çekilmez. Kesin tutarı işletme belirler, limiti aşamaz.",
  "Name not verified": "Ad doğrulanmadı",
  "The money stays in your wallet. {merchant} can take up to {amount}, never more.":
    "Paranız cüzdanınızda kalır. {merchant} en fazla {amount} tahsil edebilir, fazlasını alamaz.",
  "asks for a hold": "Ön provizyon istiyor",
  "asks for a hold, {reference}": "Ön provizyon istiyor, {reference}",
  "The merchant sets the final amount, never more than {amount}. The rest stays yours.":
    "Kesin tutarı işletme belirler, en fazla {amount} olabilir. Kalanı sizde kalır.",
  "Approve with {unlock}": "İsteği {unlock} ile onayla",
  "Approve hold": "Ön provizyonu onayla",
  "Your {unlock} confirms it.": "Onayı {unlock} ile verirsiniz.",
  "Your passkey is saved in your iCloud Keychain.":
    "Geçiş anahtarınız iCloud Anahtar Zinciri'nde kayıtlı.",
  "Your passkey is saved in your Google Password Manager.":
    "Geçiş anahtarınız Google Şifre Yöneticisi'nde kayıtlı.",
  "Your passkey is saved in your iCloud Keychain or Google Password Manager.":
    "Geçiş anahtarınız iCloud Anahtar Zinciri'nde veya Google Şifre Yöneticisi'nde kayıtlı.",
  "Review and approve": "İncele ve onayla",
  Decline: "Reddet",
  "Decline this request?": "Bu istek reddedilsin mi?",
  "{merchant}'s screen is not told: it shows the request as waiting until it ends, so let them know.":
    "{merchant} reddettiğinizi ekranında görmez: istek, süresi dolana kadar beklemede görünür. Kendilerine haber verin.",
  "Decline request": "İsteği reddet",
  "Declining…": "Reddediliyor…",

  // Opening the wallet
  "Open your wallet": "Cüzdanınızı açın",
  "Open your wallet to answer": "Yanıtlamak için cüzdanınızı açın",
  "Open your wallet first": "Önce cüzdanınızı açın",
  "Open your wallet below to approve or decline it. No app to install, nothing to write down.":
    "Onaylamak ya da reddetmek için aşağıdan cüzdanınızı açın. Uygulama yüklemeniz, bir şey not etmeniz gerekmez.",
  "This offline demo uses a demo wallet with $250 of pretend money. Nothing is on chain.":
    "Bu çevrimdışı demoda, içinde hayali 250 $ olan bir demo cüzdanı kullanırsınız. Zincir üzerinde hiçbir işlem yapılmaz.",
  "Try with a demo wallet": "Demo cüzdanıyla dene",
  "Demo wallet: made-up address, cannot sign": "Demo cüzdanı: uydurma adres, imza atamaz",
  "Passkey wallets run on the testnet build: Face ID on iPhone, fingerprint or screen lock on Android. No password, no recovery words.":
    "Geçiş anahtarlı cüzdanlar testnet sürümünde çalışır: iPhone'da Face ID, Android'de parmak izi veya ekran kilidi. Parola yok, kurtarma kelimesi yok.",
  "A test wallet that opens with your phone’s own lock: Face ID on iPhone, fingerprint or screen lock on Android. No app to install. Test money only.":
    "Telefonunuzun kendi kilidiyle açılan bir test cüzdanı: iPhone'da Face ID, Android'de parmak izi veya ekran kilidi. Uygulama yüklemeniz gerekmez. Yalnızca test parası.",
  "Create wallet with {unlock}": "Cüzdanı {unlock} ile oluştur",
  "Face ID / fingerprint": "Face ID / parmak izi",
  "No password, no recovery words.": "Parola yok, kurtarma kelimesi yok.",
  "I already have a wallet": "Zaten cüzdanım var",
  "Opens on any device where your passkey is saved, through iCloud Keychain or Google Password Manager. Arrha checks that the wallet is yours before opening it.":
    "Geçiş anahtarınızın kayıtlı olduğu her cihazda, iCloud Anahtar Zinciri ya da Google Şifre Yöneticisi ile açılır. Arrha, açmadan önce cüzdanın sizin olduğunu kontrol eder.",
  "Passkey wallets need the testnet build. This offline demo uses a demo wallet.":
    "Geçiş anahtarlı cüzdanlar testnet sürümünde çalışır. Bu çevrimdışı demo, demo cüzdanı kullanır.",
  "This build has no fee sponsor set up, so it cannot create wallets. Use the offline demo instead.":
    "Bu kurulumda işlem ücretlerini karşılayacak hesap tanımlı değil, bu yüzden cüzdan oluşturulamıyor. Bunun yerine çevrimdışı demoyu kullanın.",
  "No passkey was used. If you have an Arrha wallet on this device, try again; otherwise create one.":
    "Geçiş anahtarı kullanılmadı. Bu cihazda Arrha cüzdanınız varsa tekrar deneyin, yoksa yeni bir cüzdan oluşturun.",
  "No passkey was made, so no wallet was created. Try again when you are ready.":
    "Geçiş anahtarı oluşturulmadığı için cüzdan da oluşturulmadı. Hazır olduğunuzda tekrar deneyin.",
  "The wallet of this passkey is from an older version of Arrha, or from before the test network was reset, so it can no longer be opened. Create a new wallet to keep testing. Test money only, nothing real is lost.":
    "Bu geçiş anahtarının cüzdanı Arrha'nın eski bir sürümünden ya da test ağı sıfırlanmadan öncesinden kaldığı için artık açılamıyor. Denemeye devam etmek için yeni bir cüzdan oluşturun. İçindeki yalnızca test parasıydı, gerçek bir kaybınız yok.",
  "Your passkey could not be used here. Nothing was opened. Try again, or create a wallet.":
    "Geçiş anahtarınız burada kullanılamadı. Cüzdan açılmadı. Tekrar deneyin ya da yeni bir cüzdan oluşturun.",
  "The passkey could not be made on this device. Nothing was created. Try again.":
    "Bu cihazda geçiş anahtarı oluşturulamadı. Cüzdan da oluşturulmadı. Tekrar deneyin.",
  "The test network service refuses this wallet ({code}): the wallet factory it came from was retired, or the test network was reset since.":
    "Test ağı hizmeti bu cüzdanı kabul etmiyor ({code}): cüzdanı oluşturan sözleşme kullanımdan kaldırıldı ya da test ağı o zamandan beri sıfırlandı.",

  // Links
  "This hold request link is not valid. Ask the merchant for a new link or QR code.":
    "Bu ön provizyon bağlantısı geçerli değil. İşletmeden yeni bir bağlantı ya da QR kod isteyin.",
  "This request is closed": "Bu istek kapandı",
  "Ask the merchant for a new link or QR code.":
    "İşletmeden yeni bir bağlantı ya da QR kod isteyin.",
  "The {amount} request from {merchant}{ref} is closed: {how}.":
    "{merchant}, {amount} ön provizyon istemişti{ref}. İstek kapandı: {how}.",
  "it is still open": "hâlâ açık",
  "it was declined": "reddedildi",
  "the merchant withdrew it": "işletme iptal etti",
  "it was approved": "onaylandı",
  "the merchant charged it": "işletme tahsil etti",
  "the merchant released it": "işletme serbest bıraktı",
  "it expired": "süresi doldu",

  // What went wrong, and whether money moved
  "Nothing was signed.": "Hiçbir şey imzalanmadı.",
  "Nothing moved.": "Para hareketi olmadı.",
  "No funds moved.": "Para hareketi olmadı.",
  "Approval cancelled.": "Onaydan vazgeçildi.",
  "You have {free} free, less than the {amount} needed. Add test USDC and try again.":
    "Kullanılabilir bakiyeniz {free}, gereken tutar ise {amount}. Test USDC ekleyip tekrar deneyin.",
  "Add test USDC and try again.": "Test USDC ekleyip tekrar deneyin.",
  "Sent, but not confirmed yet. It may still land within a minute.":
    "Gönderildi ama ağ henüz doğrulamadı. İşlem bir dakika içinde yine de tamamlanabilir.",
  "This request has expired.":
    "Bu isteğin süresi doldu. İşletmeden yeni bir istek göndermesini isteyin.",
  "That did not go through.": "İşlem tamamlanamadı.",
  "The answer was lost on the way, so it may have been sent. It may still land within a minute.":
    "Yanıt yolda kayboldu, işlem gönderilmiş olabilir. Bir dakika içinde yine de tamamlanabilir.",
  "An earlier try may have been sent and may still land. Nothing new was sent.":
    "Önceki deneme gönderilmiş olabilir ve yine de tamamlanabilir. Yeni bir işlem gönderilmedi.",
  "An approval may have been sent and may still land, so the request stays open until the test network shows it or rules it out.":
    "Bir onay gönderilmiş olabilir ve hâlâ tamamlanabilir. Test ağı sonucu gösterene kadar istek açık kalır.",
  "This hold is already approved, so it can no longer be declined":
    "Bu ön provizyon zaten onaylandı, artık reddedilemez",
  "The request is still open.": "İstek hâlâ açık.",
  "This page checks again by itself, so wait before you try again.":
    "Bu sayfa kendiliğinden yeniden kontrol ediyor, tekrar denemeden önce bekleyin.",
  "Checking the test network…": "Test ağı kontrol ediliyor…",
  "It did not go through: the test network has no trace of it.":
    "İşlem gerçekleşmedi: test ağında hiçbir izi yok.",
  "Your send of {amount} did not go through. It was for {who}.":
    "{amount} gönderiminiz gerçekleşmedi. Alıcı: {who}.",
  "The test network has no trace of it, and it can no longer arrive. Nothing moved.":
    "Test ağında hiçbir izi yok ve artık ulaşamaz. Para hareketi olmadı.",
  OK: "Tamam",
  "The test network did not answer. Try again in a moment.":
    "Test ağı yanıt vermedi. Biraz sonra tekrar deneyin.",

  // Not enough free balance, and test money
  "You have {free} free; this hold needs {amount}.":
    "Kullanılabilir bakiyeniz {free}; bu ön provizyon için {amount} gerekiyor.",
  "Decline it, or ask {merchant} for a smaller amount.":
    "İsteği reddedin ya da işletmeden ({merchant}) daha düşük bir tutar isteyin.",
  "Get test USDC first, then approve.": "Önce test USDC alın, sonra onaylayın.",
  "Top up your test dollars back to $250, then approve.":
    "Test bakiyenizi 250 dolara tamamlayın, sonra onaylayın.",
  "Your test dollars are on their way. Approve once they arrive.":
    "Test dolarlarınız yolda. Hesabınıza ulaşınca onaylayın.",
  "Other holds keep {amount} of your money.": "Paranızın {amount} kadarı başka ön provizyonlarda.",
  "Enough of it is free again by {time}, or sooner if they are charged or released.":
    "Yeterli kısmı en geç {time} itibarıyla, tahsil edilir ya da serbest bırakılırsa daha erken yeniden kullanılabilir olur.",
  "It may not be free again before this request ends.":
    "Bu isteğin süresi dolmadan yeniden kullanılabilir olmayabilir.",
  "A new wallet starts with $250.": "Yeni bir cüzdan 250 dolarla başlar.",
  "This wallet cannot cover it now.": "Bu cüzdanın bakiyesi şu an yetmiyor.",
  "The demo wallet starts with $250 and cannot be topped up.":
    "Demo cüzdanı 250 dolarla başlar, bakiye eklenemez.",
  "Test dollars on their way…": "Test dolarları yolda…",
  "Test dollars are on their way.": "Test dolarları yolda.",
  "Asking the faucet…": "Test parası isteniyor…",
  "Top up test dollars": "Test bakiyesini tamamla",
  "Top up": "Tamamla",
  "Test USDC": "Test USDC",
  "Get test USDC": "Test USDC al",
  "Test USDC sent": "Test USDC gönderildi",
  "Free test money from the testnet faucet, once per wallet.":
    "Test ağından ücretsiz test parası, her cüzdana bir kez.",
  "Tops up to $250 when you drop below $200, every 6 hours.":
    "Bakiyeniz 200 doların altına inince 250 dolara tamamlayabilirsiniz, en çok 6 saatte bir.",
  "Next top-up to $250 from {time}.":
    "Bakiyenizi {time} itibarıyla yeniden 250 dolara tamamlayabilirsiniz.",
  "You are below $200: top up to $250 now.":
    "Bakiyeniz 200 doların altında: şimdi 250 dolara tamamlayın.",

  // The balance
  Balance: "Bakiye",
  Loading: "Yükleniyor",
  "Loading balances…": "Bakiye yükleniyor…",
  "{amount} on hold for {merchant}": "{merchant} için {amount} bloke",
  "{amount} on hold for {count} merchants": "{count} işletme için {amount} bloke",
  "{amount} free to use": "{amount} kullanılabilir",
  "Updated just now": "Az önce güncellendi",
  "Updated {n} s ago": "{n} sn önce güncellendi",
  "Updated {n} min ago": "{n} dk önce güncellendi",
  "Updated at {time}": "Son güncelleme: {time}",
  "Couldn't load your balances from the test network. Arrha tries again every 15 s.":
    "Bakiyeniz test ağından alınamadı. Arrha 15 saniyede bir yeniden dener.",
  "Couldn't refresh your balances, so they may be out of date. Arrha tries again every 15 s.":
    "Bakiyeniz yenilenemedi, gördüğünüz tutar eski olabilir. Arrha 15 saniyede bir yeniden dener.",

  // Holds
  "Also waiting for you ({count})": "Sizi bekleyen diğer istekler ({count})",
  "{amount} until {until}": "{amount}, bitiş: {until}",
  Review: "İncele",
  "Active holds ({count})": "Aktif ön provizyonlar ({count})",
  "Nothing is held right now. A merchant shares a link or QR code when they need a hold.":
    "Şu an bloke paranız yok. Ön provizyon gerektiğinde işletme sizinle bir bağlantı ya da QR kod paylaşır.",
  "Your wallet is full: {max} holds at once. Remove closed ones to make room.":
    "Cüzdanınızda yer kalmadı: aynı anda en fazla {max} ön provizyon tutulabilir. Yer açmak için kapananları kaldırın.",
  "You can have {max} holds at once. Remove closed ones to make room.":
    "Aynı anda en fazla {max} ön provizyon tutulabilir. Yer açmak için kapananları kaldırın.",
  "On hold for {merchant}": "{merchant} için bloke",
  "Still your money. It never left your wallet, it is only set aside.":
    "Para hâlâ sizin. Cüzdanınızdan hiç çıkmadı, yalnızca kenara ayrıldı.",
  "Hold for {merchant}": "{merchant} için ön provizyon",
  "Hold ends by itself in": "Bitişe kalan süre",
  "The hold is ending now": "Ön provizyonun süresi doluyor",
  "less than a minute": "bir dakikadan az",
  "{d}d {h}h {m}m": "{d} gün {h} sa {m} dk",
  "{h}h {m}m": "{h} sa {m} dk",
  "{m}m": "{m} dk",
  "If nothing is charged by {until}, all {amount} comes back on its own.":
    "{until} tarihine kadar tahsilat yapılmazsa tüm tutar ({amount}) kendiliğinden serbest kalır.",
  "If nothing more is charged by {until}, the {amount} left comes back on its own.":
    "{until} tarihine kadar başka tahsilat yapılmazsa kalan {amount} kendiliğinden serbest kalır.",
  "Approved##step": "Onay",
  "Charged##step": "Tahsilat",
  "Released##step": "Serbest",
  "Ended##step": "Süre doldu",
  "Done:": "Tamam:",
  "Next:": "Sırada:",
  "Skipped:": "Atlandı:",
  "Later:": "Daha sonra:",
  "{amount} set aside": "{amount} ayrıldı",
  "{amount} paid so far": "Şimdiye dek {amount} ödendi",
  "{amount} paid": "{amount} ödendi",
  "The merchant sets the amount": "Tutarı işletme belirler",
  "The rest came back by itself when the hold ended.":
    "Kalanı, süre dolunca kendiliğinden geri döndü.",
  "The rest comes back": "Kalanı serbest kalır",
  "Nothing charged": "Tahsilat yok",
  "{amount} back on its own": "{amount} kendiliğinden serbest",
  "{amount} back, instantly": "{amount} anında serbest",
  "Nothing left to return": "Kalan tutar yok",
  "The hold ended. All {amount} is back in your balance":
    "Süre doldu. {amount} yeniden kullanılabilir",
  "Nobody had to press anything. Once the time was up, nobody could charge it.":
    "Bunun için kimse bir düğmeye basmadı. Süre dolduktan sonra kimse tahsilat yapamaz.",
  "Nothing charged, {amount} back in your balance":
    "Tahsilat yapılmadı, {amount} yeniden kullanılabilir",
  "{merchant} released the whole hold. It never left your wallet.":
    "{merchant} ön provizyonun tamamını serbest bıraktı. Paranız cüzdanınızdan hiç çıkmadı.",
  "{amount} charged": "{amount} tahsil edildi",
  "{merchant} charged the full hold. Nothing else moved.":
    "{merchant} ön provizyonun tamamını tahsil etti. Başka para hareketi olmadı.",
  "{amount} charged, {back} back in your balance":
    "{amount} tahsil edildi, {back} yeniden kullanılabilir",
  "Released the moment {merchant} charged. No waiting days for a refund.":
    "Kalan tutar, {merchant} tahsilatı yapar yapmaz serbest kaldı. İade için günlerce beklemezsiniz.",
  Dismiss: "Kapat",

  // Closed holds
  "Closed holds ({count})": "Kapanan ön provizyonlar ({count})",
  "Holds that were charged or ended. Remove them to make room.":
    "Tahsil edilen ya da süresi dolanlar. Yer açmak için kaldırın.",
  "Expired. Nothing was taken; {amount} is free again.":
    "Süresi doldu. Tahsilat yapılmadı; {amount} yeniden kullanılabilir.",
  "Released in full. Nothing was taken.": "Tamamı serbest bırakıldı. Tahsilat yapılmadı.",
  "{merchant} took {amount}.": "{merchant} {amount} tahsil etti.",
  "{merchant} took {amount}; {back} is free again in your wallet.":
    "{merchant} {amount} tahsil etti; {back} cüzdanınızda yeniden kullanılabilir.",
  "Remove {count} closed hold": "Kapanan {count} ön provizyonu kaldır",
  "Remove {count} closed holds": "Kapanan {count} ön provizyonu kaldır",
  "Removing {n} of {total}…": "Kaldırılıyor: {n}/{total}…",
  "Removed {done} of {total}.": "{total} ön provizyonun {done} tanesi kaldırıldı.",
  "Each one frees a hold slot.": "Her biri yeni bir ön provizyona yer açar.",
  "In the offline demo nothing is signed.": "Çevrimdışı demoda imza atılmaz.",
  "Your passkey asks once; Arrha pays the network fees.":
    "Geçiş anahtarınızla bir kez onaylarsınız. Ağ ücretlerini Arrha karşılar.",
  "Your passkey asks {count} times, once per hold; Arrha pays the network fees.":
    "Geçiş anahtarınızla {count} kez onaylarsınız, her ön provizyon için bir kez. Ağ ücretlerini Arrha karşılar.",
  "Removing a closed hold tidies your wallet and makes room for new ones. Nothing moves. Active holds cannot be removed.":
    "Kapananları kaldırınca cüzdanınız sadeleşir, yenilerine yer açılır. Para hareketi olmaz. Aktif ön provizyonlar kaldırılamaz.",

  // More: history, details, sign out
  More: "Diğer",
  History: "Geçmiş",
  "Every hold, charge, release and send.":
    "Tüm ön provizyonlar, tahsilatlar, serbest kalan tutarlar ve gönderdikleriniz.",
  "You approved": "Onayladınız",
  "You declined": "Reddettiniz",
  "Merchant withdrew the request": "İşletme isteği iptal etti",
  "Merchant charged": "İşletme tahsil etti",
  "Merchant released the rest": "İşletme kalanı serbest bıraktı",
  "Hold expired": "Ön provizyonun süresi doldu",
  "{amount} held": "{amount} bloke",
  "+{amount} free": "+{amount} serbest",
  "You sent to {address}": "Gönderdiniz: {address}",
  "Loading your sends…": "Gönderdikleriniz yükleniyor…",
  "Couldn't load your sends from the test network, so they are missing here. Arrha tries again every 15 s.":
    "Gönderdikleriniz test ağından alınamadı, bu yüzden burada görünmüyor. Arrha 15 saniyede bir yeniden dener.",
  "Couldn't refresh your sends; the newest ones may be missing. Arrha tries again every 15 s.":
    "Gönderdikleriniz yenilenemedi, en yenileri eksik olabilir. Arrha 15 saniyede bir yeniden dener.",
  "Sends from the last 7 days, read from the test network.":
    "Son 7 günde gönderdikleriniz, test ağından okunur.",
  "Wallet details": "Cüzdan ayrıntıları",
  "Address, exact balance and how fresh it is.": "Adres, tam bakiye ve son güncelleme.",
  "Passkey wallet on Stellar testnet": "Stellar testnet (test ağı) üzerinde geçiş anahtarlı cüzdan",
  "Demo wallet": "Demo cüzdanı",
  "Exact balance: {amount} test USDC on Stellar testnet":
    "Tam bakiye: {amount} test USDC, Stellar testnet (test ağı)",
  "Exact balance: {amount} USDC (demo)": "Tam bakiye: {amount} USDC (demo)",
  "Sign out": "Çıkış yap",
  "Your passkey stays on this device. Open the wallet again any time.":
    "Geçiş anahtarınız bu cihazda kalır. Cüzdanı istediğiniz zaman yeniden açabilirsiniz.",

  // Send
  Send: "Gönder",
  "Send USDC": "USDC gönder",
  "$, test USDC on testnet": "Tutarlar dolar cinsinden, testnet üzerinde test USDC",
  "Send to a demo hotel": "Demo otele gönder",
  "Demo Hotel, test only": "Demo Otel, yalnızca test",
  "Test money goes back to Arrha's test pool.": "Test parası Arrha'nın test havuzuna döner.",
  "Send to <b>{name}</b>": "Alıcı: <b>{name}</b>",
  "Arrha’s test account on Stellar testnet:": "Arrha'nın Stellar testnet üzerindeki test hesabı:",
  "demo hotel address": "demo otel adresi",
  "Use another address": "Başka bir adres kullan",
  "Send to (Stellar address)": "Alıcı (Stellar adresi)",
  "Starts with G or C.": "G ya da C ile başlar.",
  "Amount ($, test USDC)": "Tutar ($, test USDC)",
  "Send amount ($, test USDC)": "Gönderilecek tutar ($, test USDC)",
  Max: "Tümü",
  "Loading what you can send…": "Gönderebileceğiniz tutar yükleniyor…",
  "Up to {amount} free to send. Money on hold stays put.":
    "En fazla {amount} gönderebilirsiniz. Bloke tutar gönderilemez.",
  "Enter the address to send to.": "Göndereceğiniz adresi girin.",
  "A Stellar address starts with G or C.": "Stellar adresi G ya da C ile başlar.",
  "That is not a full Stellar address: it has 56 letters and digits.":
    "Bu tam bir Stellar adresi değil: adres 56 harf ve rakamdan oluşur.",
  "That address has a typo: its checksum does not match. Copy it again.":
    "Bu adreste yazım hatası var: kontrol kodu tutmuyor. Adresi yeniden kopyalayın.",
  "{amount} USDC would reach into held funds.": "{amount} USDC, kullanılabilir bakiyenizi aşıyor.",
  "You can send up to {amount}.": "En fazla {amount} gönderebilirsiniz.",
  "The rest is held for a merchant.": "Kalanı bir işletme için bloke.",
  "The rest is held: {holds}.": "Kalanı bloke: {holds}.",
  "{amount} for {merchant} until {until}": "{merchant} için {amount} ({until} tarihine kadar)",
  "{list} and {last}": "{list} ve {last}",
  "Nothing moved. Your wallet keeps held money in place until the merchant charges or releases it, or the hold ends.":
    "Para hareketi olmadı. Bloke tutar tahsil edilene, serbest bırakılana ya da süresi dolana kadar cüzdanınızda kalır.",
  "Send {amount} instead": "{amount} USDC gönder",

  // The guided demo, on the guest's side
  "Back to the front desk": "Resepsiyona dön",
  "Finish the story": "Hikâyeyi bitir",
};

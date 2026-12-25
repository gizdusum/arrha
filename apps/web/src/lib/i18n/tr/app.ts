import type { Dictionary } from "../translate.ts";

export const app: Dictionary = {
  "Not found": "Bulunamadı",
  "This request link has been used too often. Ask the desk for a new link.":
    "Bu istek bağlantısı çok fazla kullanıldı. Resepsiyondan yeni bir bağlantı isteyin.",
  "This origin may not call the beta API.": "Bu siteden beta servisine istek gönderilemez.",
  "Unlock the beta first.": "Önce beta kodunuzu girin.",
  "That request has ended or its id is not valid.":
    "Bu isteğin süresi dolmuş ya da kimliği geçerli değil.",
  "Beta access is unavailable right now. Try again in a minute.":
    "Beta erişimi şu an kullanılamıyor. Bir dakika sonra tekrar deneyin.",
  "Too many tries. Wait a few minutes, then try again.":
    "Çok fazla deneme yapıldı. Birkaç dakika bekleyip tekrar deneyin.",
  "That code did not work. Check it and try again.":
    "Bu kod kabul edilmedi. Kontrol edip tekrar deneyin.",
  "Try again in a minute.": "Bir dakika sonra tekrar deneyin.",
  "Too many phone links. Wait a few minutes.":
    "Çok fazla telefon bağlantısı istendi. Birkaç dakika bekleyin.",
  "Too many tries. Wait a few minutes.": "Çok fazla deneme yapıldı. Birkaç dakika bekleyin.",
  "Fystack settlement is not configured": "Fystack hesabına aktarım ayarlanmamış",
  "{amount} released": "{amount} serbest bırakıldı",
  "Mock: not on chain yet": "Demo: henüz zincir üzerinde değil",
  Mock: "Demo",
  "Waiting for guest": "Misafir bekleniyor",
  Cancelled: "İptal edildi",
  Copy: "Kopyala",
  Copied: "Kopyalandı",
  "Copy failed": "Kopyalanamadı",
  "{what} copied.": "{what} kopyalandı.",
  "Could not copy the {what}. Select it and copy it by hand.":
    "Kopyalanamadı: {what}. Metni seçip elle kopyalayın.",
  Link: "Bağlantı",
  address: "adres",
  "Hide full {label}:": "Tamamını gizle, {label}:",
  "Show full {label}:": "Tamamını göster, {label}:",
  "{label} copied": "{label} kopyalandı",
  "Copy {label} {value}": "Kopyala, {label}: {value}",
  "Face ID or fingerprint": "Face ID veya parmak izi",
  Prepare: "Hazırla",
  "Sign##stage": "İmzala",
  "Save in this browser": "Bu tarayıcıya kaydet",
  "Update the demo": "Demoyu güncelle",
  Sending: "Gönderiliyor",
  Confirmed: "Doğrulandı",
  "Waiting for {unlock}…": "Bekleniyor: {unlock}…",
  "Preparing…": "Hazırlanıyor…",
  "Signing…": "İmzalanıyor…",
  "Saving…": "Kaydediliyor…",
  "Updating…": "Güncelleniyor…",
  "Confirming…": "Doğrulanıyor…",
  "Approve on this device with Face ID, your fingerprint or your screen lock.":
    "Bu cihazda Face ID, parmak izi veya ekran kilidiyle onaylayın.",
  "Preparing the mock action.": "Demo işlemi hazırlanıyor.",
  "Signing with this desk's demo key.": "Resepsiyonun demo anahtarıyla imzalanıyor.",
  "Saving in this browser (offline demo).": "Bu tarayıcıya kaydediliyor (çevrimdışı demo).",
  "Sending. This takes about 5 seconds.": "Gönderiliyor. Yaklaşık 5 saniye sürer.",
  "Updating the demo.": "Demo güncelleniyor.",
  "Almost done, confirming (a few seconds).": "Neredeyse bitti, doğrulanıyor (birkaç saniye).",
  "Done in the offline demo.": "Çevrimdışı demoda tamamlandı.",
  "Confirmed.": "Doğrulandı.",
  "Approval cancelled. Nothing was signed.": "Onaydan vazgeçildi. Hiçbir şey imzalanmadı.",
  "The action did not go through.": "İşlem tamamlanamadı.",
  done: "tamamlandı",
  failed: "başarısız",
  "Offline demo": "Çevrimdışı demo",
  "the guest": "misafir",
  "Charge {amount}": "{amount} tahsil et",
  "Charge {amount} and release {rest} to the guest?":
    "Misafirden {amount} tahsil edilip {rest} serbest bırakılsın mı?",
  "Charge {amount} and release {rest} to {who}?":
    "{amount} tahsil edilip {rest} serbest bırakılsın mı? ({who})",
  "This closes the hold. It cannot be undone.": "Bu işlem ön provizyonu kapatır ve geri alınamaz.",
  "Charge {amount} to the guest?": "Misafirden {amount} tahsil edilsin mi?",
  "Charge {amount} to {who}?": "{amount} tahsil edilsin mi? ({who})",
  "{amount} stays held.": "{amount} bloke kalır.",
  "A charge cannot be returned from here.": "Tahsil edilen tutar buradan geri gönderilemez.",
  "Release {amount} to the guest and close the hold?":
    "{amount} misafir için serbest bırakılıp ön provizyon kapatılsın mı?",
  "Release {amount} to {who} and close the hold?":
    "{amount} serbest bırakılıp ön provizyon kapatılsın mı? ({who})",
  "Release {amount}": "{amount} serbest bırak",
  "Nothing more can be charged from this hold.": "Bu ön provizyondan artık tahsilat yapılamaz.",
  "Cancel this hold request?": "Bu ön provizyon isteği iptal edilsin mi?",
  "Keep it": "Kalsın",
  "The network is checked first. If the guest approved it already, it stays and you see the hold here.":
    "Önce ağ kontrol edilir. Misafir zaten onayladıysa istek kalır, ön provizyonu burada görürsünüz.",
  "Remove {count} closed hold from your wallet?":
    "Kapanan {count} ön provizyon cüzdanınızdan kaldırılsın mı?",
  "Remove {count} closed holds from your wallet?":
    "Kapanan {count} ön provizyon cüzdanınızdan kaldırılsın mı?",
  "Remove {count} hold": "{count} ön provizyonu kaldır",
  "Remove {count} holds": "{count} ön provizyonu kaldır",
  "Keep them": "Kalsın",
  "No funds move. The merchant keeps its record.": "Para hareketi olmaz. İşletmenin kaydı durur.",
  "Send {amount} to {who}?": "{amount} gönderilsin mi? (Alıcı: {who})",
  "Send {amount}": "{amount} gönder",
  "A transfer cannot be undone.": "Gönderilen para geri alınamaz.",
  "Free##bar": "Kullanılabilir",
  "Held##bar": "Bloke",
  "Charged##bar": "Tahsil edilen",
  "Released##bar": "Serbest bırakılan",
  "{amount} free": "{amount} kullanılabilir",
  "No {unit}": "{unit} yok",
  "Offline demo: nothing here is on chain. Holds and balances live in this browser.":
    "Çevrimdışı demo: burada hiçbir şey zincir üzerinde değil. Ön provizyonlar ve bakiyeler bu tarayıcıda tutulur.",
  "the merchant##subject": "İşletme",
  "Held {amount} for {who}.": "{who} için {amount} bloke edildi.",
  "The money is still in your wallet. Nothing was sent.":
    "Para hâlâ cüzdanınızda. Hiçbir şey gönderilmedi.",
  "The guest approved a hold of {amount}.": "Misafir {amount} tutarındaki ön provizyonu onayladı.",
  "The money stays in the guest's wallet until you charge it.":
    "Siz tahsil edene kadar para misafirin cüzdanında kalır.",
  "You declined the request.": "İsteği reddettiniz.",
  "The guest declined the request.": "Misafir isteği reddetti.",
  "Nothing was held and nothing moved. {who}'s screen is not told: it shows the request as waiting until it ends, so let them know.":
    "Para bloke edilmedi, hareket de etmedi. {who} reddettiğinizi ekranında görmez: istek, süresi dolana kadar beklemede görünür. Kendilerine haber verin.",
  "Nothing was held and nothing moved.": "Para bloke edilmedi, hareket de etmedi.",
  "{who} cancelled the request.": "{who} isteği iptal etti.",
  "Request cancelled.": "İstek iptal edildi.",
  "{who} charged {amount}.": "{who} {amount} tahsil etti.",
  "Charged {amount}.": "{amount} tahsil edildi.",
  "{amount} is free again in your wallet. Nothing is held now.":
    "{amount} cüzdanınızda yeniden kullanılabilir. Artık bloke para yok.",
  "{amount} released to the guest. The hold is closed.":
    "{amount} misafir için serbest bırakıldı. Ön provizyon kapandı.",
  "{amount} released to {who}. The hold is closed.":
    "{amount} serbest bırakıldı ({who}). Ön provizyon kapandı.",
  "{amount} is still held.": "{amount} hâlâ bloke.",
  "Nothing is held now.": "Artık bloke para yok.",
  "{who} released {amount}.": "{who} {amount} serbest bıraktı.",
  "It never left your wallet and is free to use again.":
    "Para cüzdanınızdan hiç çıkmadı, yeniden kullanılabilir.",
  "Released {amount} to the guest.": "{amount} misafir için serbest bırakıldı.",
  "Released {amount} to {who}.": "{amount} serbest bırakıldı ({who}).",
  "Nothing was charged in this step. The hold is closed.":
    "Bu adımda tahsilat yapılmadı. Ön provizyon kapandı.",
  "The hold expired. {amount} is free again.":
    "Ön provizyonun süresi doldu. {amount} yeniden kullanılabilir.",
  "Nobody can charge it any more.": "Artık kimse bu parayı tahsil edemez.",
  "It can no longer be charged.": "Artık tahsil edilemez.",
  "Sent {amount} to {who}.": "{amount} gönderildi. Alıcı: {who}.",
  "Held funds were not touched.": "Bloke paraya dokunulmadı.",
  "Removed {count} closed hold.": "Kapanan {count} ön provizyon kaldırıldı.",
  "Removed {count} closed holds.": "Kapanan {count} ön provizyon kaldırıldı.",
  "No funds moved. The merchant keeps its record.":
    "Para hareketi olmadı. İşletmenin kaydı duruyor.",
  "Pending transaction {hash} on stellar.expert, opens in a new tab":
    "Bekleyen işlem {hash}, stellar.expert üzerinde, yeni sekmede açılır",
  "Transaction {hash} on stellar.expert, opens in a new tab":
    "İşlem {hash}, stellar.expert üzerinde, yeni sekmede açılır",
  "Pending tx": "Bekleyen işlem",
  "View tx": "İşlemi gör",
  "The hold service is still loading. Try again in a moment.":
    "Ön provizyon servisi hâlâ yükleniyor. Birazdan tekrar deneyin.",
  "Something went wrong. Nothing was changed; please try again.":
    "Bir sorun çıktı. Hiçbir şey değişmedi. Lütfen tekrar deneyin.",
  "Enter an amount like 120 or 120.50": "120 veya 120,50 gibi bir tutar girin",
  "At most {n} decimals": "En fazla {n} ondalık basamak girin",
  "The smart-account backend needs NEXT_PUBLIC_ARRHA_POLICY_ID, NEXT_PUBLIC_USDC_SAC_ID and NEXT_PUBLIC_RELAYER_URL":
    "Akıllı hesap bağlantısı için NEXT_PUBLIC_ARRHA_POLICY_ID, NEXT_PUBLIC_USDC_SAC_ID ve NEXT_PUBLIC_RELAYER_URL gerekli",
  "The fee sponsor is not configured": "İşlem ücretlerini karşılayan servis ayarlanmamış",
  "The Arrha policy and token are not configured": "Arrha sözleşmesi ve test USDC ayarlanmamış",
  "A hold can last at most 31 days": "Bir ön provizyon en fazla 31 gün sürebilir",
  "The hold expiry is already past": "Ön provizyonun bitiş zamanı geçmiş",
  "Capture amount must be greater than zero": "Tahsil edilecek tutar sıfırdan büyük olmalı",
  "This hold's expiry time has passed": "Bu ön provizyonun süresi doldu",
  "Not captured: {reason}": "Tahsil edilemedi: {reason}",
  "The capture ({hash}) is confirmed but the hold does not show it yet. Refresh before trying again.":
    "Tahsilat ({hash}) doğrulandı ama ön provizyonda henüz görünmüyor. Tekrar denemeden önce sayfayı yenileyin.",
  "Hold not found on chain": "Ön provizyon zincir üzerinde bulunamadı",
  "Only the hold's merchant can release":
    "Ön provizyonu yalnızca onu isteyen işletme serbest bırakabilir",
  "The release ({hash}) is confirmed but the hold does not show it yet. Refresh before trying again.":
    "Serbest bırakma ({hash}) doğrulandı ama ön provizyonda henüz görünmüyor. Tekrar denemeden önce sayfayı yenileyin.",
  "The network refused the capture: it is larger than what is left of the hold":
    "Ağ tahsilatı reddetti: tutar, ön provizyondan kalandan fazla",
  "The network refused the capture: it is larger than what is left of the hold ({amount} USDC)":
    "Ağ tahsilatı reddetti: tutar, ön provizyondan kalandan ({amount} USDC) fazla",
  "The network refused the capture: the hold is closed":
    "Ağ tahsilatı reddetti: ön provizyon kapanmış",
  "The network refused the capture as not yours":
    "Ağ tahsilatı reddetti: bu ön provizyon sizin için alınmamış",
  "The network refused the capture: the hold has expired":
    "Ağ tahsilatı reddetti: ön provizyonun süresi dolmuş",
  "The capture failed": "Tahsilat yapılamadı",
  "Only address credentials can be signed": "Yalnızca adres yetkileri imzalanabilir",
  "This entry is for another signer": "Bu yetki kaydı başka bir imzacıya ait",
  "Release needs only the merchant's authorization":
    "Serbest bırakmak için yalnızca işletmenin onayı gerekir",
  "Release needs exactly the merchant's authorization":
    "Serbest bırakmak için yalnızca işletmenin onayı gerekir",
  "The configured token is not this asset's contract":
    "Ayarlanan token bu varlığın sözleşmesi değil",
  "Testnet friendbot answered {status}": "Test ağının hesap açma servisi hata verdi ({status})",
  "The trustline transaction was rejected": "Hesabı USDC almaya hazırlayan işlem reddedildi",
  "The trustline transaction {status}":
    "Hesabı USDC almaya hazırlayan işlem doğrulanamadı ({status})",
  "Amount must be greater than zero": "Tutar sıfırdan büyük olmalı",
  "Not a settlement account": "Bu adres bir aktarım hesabı değil",
  "Available balance ({amount} USDC) is lower than the hold amount":
    "Kullanılabilir bakiye ({amount} USDC) ön provizyon tutarından düşük",
  "The approval was confirmed but the hold does not show yet. Refresh before trying again.":
    "Onay doğrulandı ama ön provizyon henüz görünmüyor. Tekrar denemeden önce sayfayı yenileyin.",
  "Cannot send to yourself": "Kendinize gönderemezsiniz",
  "That is not a Stellar address": "Bu bir Stellar adresi değil",
  "That would dip into funds held for a merchant":
    "Bu tutar, bir işletme için bloke edilmiş paraya dokunur",
  "This hold is not on the chain any more": "Bu ön provizyon artık zincir üzerinde değil",
  "An active hold cannot be removed": "Aktif bir ön provizyon kaldırılamaz",
  "The removal ({hash}) is confirmed but the hold still shows. Refresh before trying again.":
    "Kaldırma işlemi ({hash}) doğrulandı ama ön provizyon hâlâ görünüyor. Tekrar denemeden önce sayfayı yenileyin.",
  "The network did not answer within {seconds} s.": "Ağ {seconds} saniye içinde yanıt vermedi.",
  "Arrha runs on Stellar testnet only": "Arrha yalnızca Stellar testnet üzerinde çalışır",
  "Transaction {hash} failed on the network": "İşlem {hash} ağda başarısız oldu",
  "Transaction {hash} was sent but is not confirmed yet. Refresh in a minute before trying again.":
    "İşlem {hash} gönderildi ama ağ henüz doğrulamadı. Tekrar denemeden önce bir dakika bekleyip sayfayı yenileyin.",
  "{fn} returned nothing": "{fn} yanıtı boş geldi",
  "The network did not return this hold just now. Refresh in a moment.":
    "Ağ bu ön provizyonu şu an göstermedi. Birazdan sayfayı yenileyin.",
  "Could not reach the fee sponsor": "İşlem ücretlerini karşılayan servise ulaşılamadı",
  "The fee sponsor answered {status}": "İşlem ücretlerini karşılayan servis hata verdi ({status})",
  "Unexpected fee sponsor answer":
    "İşlem ücretlerini karşılayan servisten beklenmeyen bir yanıt geldi",
  "Unexpected faucet answer": "Test USDC servisinden beklenmeyen bir yanıt geldi",
  "Expiry must be in the future": "Bitiş zamanı şu andan sonra olmalı",
  "Holds are in testnet USDC only": "Ön provizyonlar yalnızca testnet USDC ile alınır",
  "Only a request made here can be shared": "Yalnızca burada oluşturulan bir istek paylaşılabilir",
  "The payer has already approved this hold; release it instead":
    "Misafir bu ön provizyonu zaten onaylamış; iptal etmek yerine serbest bırakın",
  "Hold request not found": "Ön provizyon isteği bulunamadı",
  "This request has expired": "Bu isteğin süresi doldu",
  "Only testnet USDC can be sent here": "Buradan yalnızca testnet USDC gönderilebilir",
  "Hold not found": "Ön provizyon bulunamadı",
  "Only the payer's own wallet can remove its holds":
    "Ön provizyonları yalnızca misafirin kendi cüzdanı kaldırabilir",
  "Unknown token": "Bilinmeyen token",
  "This request was cancelled; the payer's hold for it can only be released":
    "Bu istek iptal edilmişti; misafirin onayladığı ön provizyon yalnızca serbest bırakılabilir",
  "This hold reference is not valid.": "Bu ön provizyon kaydı geçerli değil.",
  "The network could not be read reliably just now. Try again in a moment.":
    "Ağdan şu an güvenilir bir yanıt alınamadı. Birazdan tekrar deneyin.",
  "This app's wallet factory setting is not the Arrha factory. Check the configuration before trusting any hold.":
    "Bu uygulamadaki cüzdan oluşturma ayarı Arrha'ya ait değil. Herhangi bir ön provizyona güvenmeden önce ayarları kontrol edin.",
  "The payer's wallet was not created by the Arrha wallet factory, so its hold cannot be trusted.":
    "Misafirin cüzdanı Arrha ile oluşturulmamış; bu yüzden ön provizyonuna güvenilemez.",
  "The payer's wallet is not protected by the Arrha guard for this token, so the held funds could be moved.":
    "Misafirin cüzdanında Arrha koruması yok; bloke para başka yere gönderilebilir.",
  "The payer's wallet has a rule that is not an Arrha hold and could move the held funds. Do not ship against this hold.":
    "Misafirin cüzdanında Arrha'ya ait olmayan ve bloke parayı hareket ettirebilecek bir kural var. Bu ön provizyona güvenerek hizmet veya ürün vermeyin.",
  "The hold's rule in the payer's wallet is not an Arrha hold for you.":
    "Misafirin cüzdanındaki kural, sizin için alınmış bir Arrha ön provizyonu değil.",
  "No hold is recorded for this rule.": "Bu kural için kayıtlı bir ön provizyon yok.",
  "This hold is for another merchant or token.":
    "Bu ön provizyon başka bir işletme veya token için.",
  "The hold is for a different amount than you requested.":
    "Ön provizyonun tutarı istediğinizden farklı.",
  "This hold has been released.": "Bu ön provizyon serbest bırakıldı.",
  "This hold has been captured in full.": "Bu ön provizyonun tamamı tahsil edildi.",
  "This hold has expired.": "Bu ön provizyonun süresi doldu.",
  "This hold ends in less than about 10 minutes, too soon to rely on.":
    "Bu ön provizyonun bitmesine yaklaşık 10 dakikadan az kaldı; güvenmek için çok kısa.",
  "The payer's wallet holds less than its active holds add up to, so this hold may not be fully capturable.":
    "Misafirin cüzdanındaki para, aktif ön provizyonlarının toplamından az; bu ön provizyonun tamamı tahsil edilemeyebilir.",
  "Available balance is lower than the hold amount":
    "Kullanılabilir bakiye ön provizyon tutarından düşük",
  "Only the hold's merchant can capture":
    "Yalnızca ön provizyonu isteyen işletme tahsilat yapabilir",
  "Capture is larger than what the payer approved":
    "Tahsil edilmek istenen tutar misafirin onayladığından fazla",
  "No hold rule of this wallet for that hold": "Bu cüzdanda o ön provizyona ait bir kural yok",
  "Mock merchant cannot sign": "Demo işletmesi imza atamaz",
  "Beta access required. Open the app and enter your beta code.":
    "Beta erişimi gerekli. Uygulamayı açıp beta kodunuzu girin.",
  "Beta access is not set up on this server.": "Beta erişimi bu sunucuda hazır değil.",
  "Saved in your iCloud Keychain.": "iCloud Anahtar Zinciri'nize kaydedilir.",
  fingerprint: "parmak izi",
  "fingerprint or screen lock": "parmak izi veya ekran kilidi",
  "Saved in your Google Password Manager.": "Google Şifre Yöneticisi'ne kaydedilir.",
  "Saved in your iCloud Keychain or Google Password Manager.":
    "iCloud Anahtar Zinciri'ne veya Google Şifre Yöneticisi'ne kaydedilir.",
  "demo rate, not live": "demo kuru, güncel değil",
  "Reflector, indicative": "Reflector, gösterge amaçlı",
  "Method not allowed": "Bu istek türü desteklenmiyor",
  "tx must be a transaction hash": "tx bir işlem kimliği olmalı",
  "Payment {hash} may have landed (its outcome is unknown); check it before sending again.":
    "Ödeme {hash} ulaşmış olabilir (sonucu bilinmiyor); yeniden göndermeden önce kontrol edin.",
  "Payment {hash} is not resolved yet; wait for it before sending again.":
    "Ödeme {hash} henüz sonuçlanmadı; yeniden göndermeden önce bekleyin.",
  "Hold is requested": "Bu ön provizyon hâlâ onay bekliyor",
  "Hold is declined": "Bu ön provizyon reddedildi",
  "Hold is cancelled": "Bu ön provizyon iptal edildi",
  "Hold is active": "Bu ön provizyon hâlâ açık",
  "Hold is captured": "Bu ön provizyondan tahsilat yapıldı",
  "Hold is released": "Bu ön provizyon serbest bırakıldı",
  "Hold is expired": "Bu ön provizyonun süresi doldu",
  "Request is requested": "Bu istek hâlâ onay bekliyor",
  "Request is approved": "Bu istek onaylandı",
  "Request is declined": "Bu istek reddedildi",
  "Request is cancelled": "Bu istek iptal edildi",
  "The network refused the capture: the hold is captured":
    "Ağ tahsilatı reddetti: ön provizyonun tamamı zaten tahsil edilmiş",
  "The network refused the capture: the hold is released":
    "Ağ tahsilatı reddetti: ön provizyon serbest bırakılmış",
  "Use POST.": "POST kullanın.",
  "The request body is too large.": "Gönderilen istek çok büyük.",
  "The request body is not valid JSON.": "Gönderilen istek geçerli bir JSON değil.",
  "Expected {func, auth[]} or {xdr} as base64.":
    "İstek {func, auth[]} veya {xdr} biçiminde, base64 olmalı.",
  "Expected {address} with a C… wallet address.":
    "İstek, C… ile başlayan bir cüzdan adresiyle {address} biçiminde olmalı.",
  "This origin may not use the relay.": "Bu siteden işlem ücreti servisi kullanılamaz.",
  "The XDR could not be decoded.": "XDR verisi okunamadı.",
  "Unsupported transaction envelope type.": "Bu işlem türü desteklenmiyor.",
  "Exactly one operation is allowed.": "Tek seferde yalnızca bir işleme izin verilir.",
  "Only contract invocations are sponsored.":
    "Yalnızca akıllı sözleşme çağrılarının ücreti karşılanır.",
  "Too many authorization entries.": "Çok fazla yetki kaydı var.",
  "Source-account authorization is never sponsored.":
    "Kaynak hesap yetkisinin ücreti hiçbir zaman karşılanmaz.",
  "Only account and contract addresses may authorize.":
    "Yalnızca hesap ve sözleşme adresleri yetki verebilir.",
  "Authorization entries may not name the sponsor.":
    "Yetki kayıtlarında ücreti karşılayan hesap yer alamaz.",
  "Fees are not covered for a merchant whose address is a contract (C…).":
    "Adresi akıllı sözleşme (C…) olan işletmeler için ağ ücreti karşılanmıyor.",
  "An authorization entry has expired.": "Bir yetki kaydının süresi doldu.",
  "An authorization entry is valid for too long.": "Bir yetki kaydının geçerlilik süresi çok uzun.",
  "An authorization entry expires too soon to land on chain. Sign again.":
    "Bir yetki kaydının süresi, işlem zincire ulaşmadan dolacak. Tekrar imzalayın.",
  "An authorization entry does not match this call.": "Bir yetki kaydı bu işlemle eşleşmiyor.",
  "The wallet's authorization entry is missing.": "Cüzdanın yetki kaydı eksik.",
  "This kind of host function is not sponsored.": "Bu tür işlemlerin ücreti karşılanmıyor.",
  "Calls to this contract are not sponsored.":
    "Bu sözleşmeye yapılan çağrıların ücreti karşılanmıyor.",
  "This function is not sponsored.": "Bu işlevin ücreti karşılanmıyor.",
  "The call arguments are malformed.": "İşlemin bilgileri hatalı.",
  "The amount must be positive.": "Tutar sıfırdan büyük olmalı.",
  "Wallets are created only through the Arrha factory.":
    "Cüzdanlar yalnızca Arrha üzerinden oluşturulur.",
  "The wallet salt must be 32 bytes.": "Cüzdanın salt değeri 32 bayt olmalı.",
  "Wallets must have exactly one passkey signer.":
    "Bir cüzdanın tam olarak bir geçiş anahtarı olmalı.",
  "Wallet creation takes no signatures.": "Cüzdan oluşturmak için imza gerekmez.",
  "Exactly one policy, the Arrha policy, is allowed.":
    "Yalnızca tek bir sözleşmeye, Arrha sözleşmesine izin verilir.",
  "Only the Arrha policy may be installed.": "Yalnızca Arrha sözleşmesi kurulabilir.",
  "The Arrha policy parameters are malformed.": "Arrha sözleşmesinin ayarları hatalı.",
  "A hold rule must apply to the USDC contract only.":
    "Ön provizyon kuralı yalnızca USDC sözleşmesine uygulanabilir.",
  "The hold rule name must be a short string.": "Ön provizyon kuralının adı kısa bir metin olmalı.",
  "A hold rule must expire.": "Ön provizyon kuralının bir bitişi olmalı.",
  "The hold expiry is out of range.": "Ön provizyonun bitiş zamanı izin verilen aralığın dışında.",
  "The wallet's default rule carries the guard and cannot be removed.":
    "Cüzdanın ana kuralı korumayı taşır, kaldırılamaz.",
  "A hold rule needs exactly one merchant signer.":
    "Ön provizyon kuralında tam olarak bir işletme imzacısı olmalı.",
  "The hold merchant must be the rule's signer.":
    "Ön provizyonun işletmesi, kuralın imzacısı olmalı.",
  "Holds must be in the configured USDC.": "Ön provizyonlar ayarlanan USDC ile olmalı.",
  "Wallet spends must transfer the configured USDC.":
    "Cüzdandan yalnızca ayarlanan USDC gönderilebilir.",
  "The transfer must come from the wallet.": "Gönderim cüzdanın kendisinden yapılmalı.",
  "The recipient is not valid.": "Alıcı geçerli değil.",
  "A capture must be signed by one merchant on one hold rule.":
    "Tahsilatı, tek bir ön provizyon için tek bir işletme imzalamalı.",
  "Only the paid merchant may sign a capture.":
    "Tahsilatı yalnızca parayı alan işletme imzalayabilir.",
  "A release needs the merchant's authorization.":
    "Serbest bırakmak için işletmenin onayı gerekir.",
  "This is not an Arrha wallet (one the Arrha factory deployed).":
    "Bu bir Arrha cüzdanı değil (Arrha ile oluşturulmamış).",
  "No such hold.": "Böyle bir ön provizyon yok.",
  "The signer is not this hold's merchant.": "İmzalayan, bu ön provizyonu isteyen işletme değil.",
  "Only the rule of a captured, released or expired hold can be removed.":
    "Yalnızca tahsil edilmiş, serbest bırakılmış veya süresi dolmuş bir ön provizyon kaldırılabilir.",
  "Could not verify chain state. Try again.": "Zincirdeki durum doğrulanamadı. Tekrar deneyin.",
  "Too many requests from this network. Try again later.":
    "Bu internet bağlantısından çok fazla istek geldi. Daha sonra tekrar deneyin.",
  "This hold's removal was just sent. Wait a minute for it to land before trying again.":
    "Bu ön provizyonu kaldırma işlemi az önce gönderildi. Tekrar denemeden önce sonuçlanması için bir dakika bekleyin.",
  "Too many requests for this wallet. Try again later.":
    "Bu cüzdandan çok fazla istek geldi. Daha sonra tekrar deneyin.",
  "Too many rejected requests. Try again in a minute.":
    "Çok fazla reddedilen istek var. Bir dakika sonra tekrar deneyin.",
  "The sponsor is busy. Try again later.":
    "İşlem ücretlerini karşılayan servis yoğun. Daha sonra tekrar deneyin.",
  "Too many new wallets right now. Try again later.":
    "Şu an çok fazla yeni cüzdan açılıyor. Daha sonra tekrar deneyin.",
  "The sponsor's daily fee budget is used up. Try again tomorrow.":
    "İşlem ücretleri için ayrılan günlük bütçe doldu. Yarın tekrar deneyin.",
  "This step costs more than the demo covers right now. Nothing was sent. Please try again in a minute; if it keeps happening, let us know.":
    "Bu adımın maliyeti şu an demonun karşıladığı tutarı aşıyor. Hiçbir şey gönderilmedi. Lütfen bir dakika sonra tekrar deneyin; sürerse bize haber verin.",
  "The prepared transaction differs from the checked call.":
    "Hazırlanan işlem, kontrol edilen işlemden farklı.",
  "The network rejected the call in simulation.": "Ağ, ön denemede işlemi reddetti.",
  "The call needs archived state restored first.":
    "Bu işlem için önce arşivlenmiş verilerin geri yüklenmesi gerekiyor.",
  "The network rejected the transaction.": "Ağ işlemi reddetti.",
  "The transaction failed on chain.": "İşlem zincir üzerinde başarısız oldu.",
  "The Stellar network is unavailable. Try again.":
    "Stellar ağına şu an ulaşılamıyor. Tekrar deneyin.",
  "The network did not take this transaction and never will. Try again.":
    "Ağ bu işlemi almadı ve almayacak. Tekrar deneyin.",
  "The network is busy. Try again.": "Ağ yoğun. Tekrar deneyin.",
  "This service is not configured.": "Bu servis ayarlanmamış.",
  "The configured wallet factory does not run the Arrha factory code.":
    "Ayarlanan cüzdan oluşturma sözleşmesi Arrha kodunu çalıştırmıyor.",
  "Something went wrong. Try again.": "Bir sorun çıktı. Tekrar deneyin.",
  "This wallet already received test USDC.": "Bu cüzdan test USDC'sini zaten aldı.",
  "This wallet was topped up a short while ago. Try again in a few hours.":
    "Bu cüzdana kısa süre önce test USDC gönderildi. Birkaç saat sonra tekrar deneyin.",
  "The faucet limit for this network is reached today.":
    "Bu internet bağlantısı için bugünkü test USDC sınırına ulaşıldı.",
  "The faucet's daily limit is reached.": "Günlük test USDC sınırına ulaşıldı.",
  "The faucet only serves wallets created through this relay.":
    "Test USDC yalnızca bu servisle oluşturulan cüzdanlara gönderilir.",
  "Test USDC is too expensive on the testnet DEX right now. Try again later.":
    "Test USDC şu an test ağının borsasında çok pahalı. Daha sonra tekrar deneyin.",
  "The faucet's daily budget is used up. Try again tomorrow.":
    "Test USDC için ayrılan günlük bütçe doldu. Yarın tekrar deneyin.",
  "The faucet could not buy test USDC. Try again later.":
    "Test USDC alınamadı. Daha sonra tekrar deneyin.",
  "the next ledger did not close in time":
    "ağdaki sıradaki kayıt zamanında kapanmadı; tekrar deneyin",
  "build() returned the same transaction again": "aynı işlem ikinci kez hazırlandı",
  "the account's auth entry is not the expected call":
    "hesabın yetki kaydı beklenen işlemle eşleşmiyor",
  "the account's auth entry has sub-invocations":
    "hesabın yetki kaydında beklenmeyen ek çağrılar var",
  "more than one auth entry for the account": "hesap için birden fazla yetki kaydı var",
  "no auth entry for the account": "hesabın yetki kaydı eksik",
  "account_address: the RPC's answer is not the address these salt and signers give":
    "ağın verdiği cüzdan adresi bu geçiş anahtarına ait değil",
  "The fee sponsor reported a different wallet address than the factory gives":
    "İşlem ücreti servisinin bildirdiği cüzdan adresi beklenenden farklı",
  "The answer was lost on the way, so your test dollars may be coming. If they are not here in two minutes, ask again.":
    "Yanıt yolda kayboldu, test dolarlarınız geliyor olabilir. İki dakika içinde görünmezse tekrar isteyin.",
  "You already have your test dollars.": "Test dolarlarınızı zaten aldınız.",
  "Arrha test wallet, {day} {time}": "Arrha test cüzdanı, {day} {time}",
  "The passkey's answer was not for this sign-in on this page. Try again.":
    "Geçiş anahtarının yanıtı bu sayfadaki girişe ait değil. Tekrar deneyin.",
  "No Arrha wallet was made with this passkey. Create a wallet first, or pick the passkey you made it with.":
    "Bu geçiş anahtarıyla oluşturulmuş bir Arrha cüzdanı yok. Önce bir cüzdan oluşturun ya da cüzdanı oluştururken kullandığınız geçiş anahtarını seçin.",
  "This passkey matches more than one wallet, so none is opened.":
    "Bu geçiş anahtarı birden fazla cüzdanla eşleşiyor, bu yüzden hiçbiri açılmadı.",
  "This passkey is no longer a signer of its Arrha wallet, so the wallet is not opened.":
    "Bu geçiş anahtarı artık Arrha cüzdanının imzacısı değil, bu yüzden cüzdan açılmadı.",
  "Passkey wallet is client-only": "Geçiş anahtarlı cüzdan yalnızca tarayıcıda çalışır",
  "Creating a passkey wallet needs the testnet fee sponsor and the Arrha policy contract, which are not configured here. Use the demo wallet for now.":
    "Geçiş anahtarıyla cüzdan oluşturmak için testnet işlem ücreti servisi ve Arrha sözleşmesi gerekir; burada ikisi de ayarlı değil. Şimdilik demo cüzdanını kullanın.",
  "The passkey's public key has an unexpected size": "Geçiş anahtarının boyutu beklenenden farklı",
  "The network gave a wallet address that does not match this passkey, so nothing is opened. Try again later.":
    "Ağın verdiği cüzdan adresi bu geçiş anahtarıyla eşleşmiyor, bu yüzden hiçbir şey açılmadı. Daha sonra tekrar deneyin.",
  "The wallet deployment is not confirmed yet. Try again in a minute.":
    "Cüzdanın kurulumu henüz doğrulanmadı. Bir dakika sonra tekrar deneyin.",
  "The configured wallet factory is not Arrha's":
    "Ayarlanan cüzdan oluşturma sözleşmesi Arrha'nın değil",
  "Arrha’s contracts are not on the test network right now. It was probably reset, and they have to be put back first. Test money only, nothing real is lost. Try again later.":
    "Arrha'nın sözleşmeleri şu anda test ağında yok. Ağ büyük olasılıkla sıfırlandı, sözleşmelerin yeniden yüklenmesi gerekiyor. Yalnızca test parası; gerçek bir kaybınız yok. Daha sonra tekrar deneyin.",
  "This wallet was not created in this browser. Create a new wallet here.":
    "Bu cüzdan bu tarayıcıda oluşturulmamış. Burada yeni bir cüzdan oluşturun.",
  "The Arrha wallet factory does not vouch for this wallet":
    "Bu cüzdanın Arrha ile oluşturulduğu doğrulanamadı",
  "This wallet's main rule is not what an Arrha wallet has, so it is not opened.":
    "Bu cüzdanın ana kuralı bir Arrha cüzdanınınkiyle aynı değil, bu yüzden açılmadı.",
  "No passkey was chosen.": "Geçiş anahtarı seçilmedi.",
  "The wallet built an unexpected transaction": "Cüzdan beklenmeyen bir işlem hazırladı",
  "The wallet built a different call than Arrha expected. Nothing was signed.":
    "Cüzdan, Arrha'nın beklediğinden farklı bir işlem hazırladı. Hiçbir şey imzalanmadı.",
  "Arrha policy contract is not configured": "Arrha sözleşmesi ayarlanmamış",
  "Time for a new test wallet": "Yeni bir test cüzdanı gerekiyor",
  "This test wallet is from an older version of Arrha, or from before the test network was reset. Create a new one to keep testing. Test money only, nothing real is lost.":
    "Bu test cüzdanı Arrha'nın eski bir sürümünden ya da test ağı sıfırlanmadan öncesinden kalma. Denemeye devam etmek için yenisini oluşturun. Yalnızca test parası; gerçek bir kaybınız yok.",
  "Create a new wallet": "Yeni cüzdan oluştur",
  "Creating wallet…": "Cüzdan oluşturuluyor…",
  "This test wallet is from an older version of Arrha, or from before the test network was reset, so it can no longer be used. Create a new wallet to keep testing. Test money only, nothing real is lost.":
    "Bu test cüzdanı Arrha'nın eski bir sürümünden ya da test ağı sıfırlanmadan öncesinden kalma, artık kullanılamıyor. Denemeye devam etmek için yeni bir cüzdan oluşturun. Yalnızca test parası; gerçek bir kaybınız yok.",
  "No passkey wallet found on this device.": "Bu cihazda geçiş anahtarlı bir cüzdan bulunamadı.",
  "Test USDC is on its way to your wallet.": "Test USDC cüzdanınıza gönderiliyor.",
  "The test USDC faucet failed: {error}": "Test USDC gönderilemedi: {error}",
  "Wallet created. This server's test USDC faucet cannot serve it.":
    "Cüzdan oluşturuldu. Bu sunucu bu cüzdana test USDC gönderemiyor.",
  "Wallet created. Test USDC is on its way.": "Cüzdan oluşturuldu. Test USDC yolda.",
  "Wallet created.": "Cüzdan oluşturuldu.",
  "Wallet created, but the test USDC faucet failed: {error}":
    "Cüzdan oluşturuldu ama test USDC gönderilemedi: {error}",
  "Signed out, but the saved passkey session could not be cleared: {error}":
    "Çıkış yapıldı ama kayıtlı geçiş anahtarı oturumu silinemedi: {error}",
  "Demo wallet cannot sign (mock)": "Demo cüzdanı imza atamaz (demo)",
};

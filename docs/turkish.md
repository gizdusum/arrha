# The Turkish version

English is the default everywhere. Turkish is a choice: the EN/TR switch in the top bar, a link
with `?lang=tr` on any page, or `https://arrha.app/tr`. The choice lives in one cookie
(`arrha-lang`), and the server renders the page in that language from the first byte.

## How a sentence gets its Turkish

- The English sentence in the code is the key. `t("Charge {amount}", { amount })` in the code,
  `"Charge {amount}": "{amount} tahsil et"` in `apps/web/src/lib/i18n/tr/<part>.ts`.
- Client components: `const t = useT()` (`@/lib/i18n/client`). Server components:
  `const t = await getT()` (`@/lib/i18n/server`). Plain functions take `t: T = en` as their last
  argument, so English callers and tests stay as they are.
- Sentences kept in constants or thrown as errors are wrapped in `msg("...")`, and shown with
  `t(constant)`. A sentence that is already filled in when it arrives (an API error, a thrown
  message) is shown with `t.message(error)`. `fill(msg("... {x}"), { x })` makes one.
- Whole sentences only, never glued pieces: Turkish has another word order. A link or a bold word
  inside a sentence uses `rich(t, "Then <a>finish the story</a>.", { a: (c) => <Link ...>{c}</Link> })`.
- Money in a value is rewritten by itself ("$1,200.50" becomes "1.200,50 $"). An amount shown
  alone: `t.money(...)`; a bare number: `t.number(...)`. Dates: pass `{ t }` to `components/ui/time`.
- One English word with two Turkish ones carries a note: `t("Release##button")`.
- `src/lib/i18n/coverage.test.ts` fails on text outside `t()`, on a missing or unused Turkish
  entry and on a lost value. `e2e/turkish.spec.ts` opens every page in Turkish.

## Voice

Plain, warm, short, always "siz". Written for a receptionist, a rent-a-car clerk and their guest,
not for a crypto reader. Rewrite the sentence the way a Turkish product would say it; do not
follow the English word order. Active verbs. No "gerçekleştirmek", "sağlamak", "bulunmaktadır".
Buttons use the short command form: "Onayla", "Tahsil et", "Devam et". Arri speaks
shortly and cheerfully about itself in the third person ("Arri acıktı ama çalışıyor!").
No em dash. Never "kazanç", "getiri" or "faiz". Never "Stellar ortağı" or anything that reads as
an affiliation: "Stellar üzerinde geliştirildi". Never sound like a live, licensed payment
service: it is a testnet prototype with test money.

## Glossary

| English                                          | Turkish                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| hold (noun)                                      | ön provizyon                                                          |
| ask for / request a hold                         | ön provizyon iste                                                     |
| hold $200 (verb)                                 | 200 $ ön provizyon al                                                 |
| deposit (hotel, car)                             | depozito                                                              |
| approve                                          | onayla                                                                |
| charge                                           | tahsil et                                                             |
| charge (noun)                                    | tahsilat                                                              |
| release (the rest)                               | (kalanı) serbest bırak; never "iade": the money never left the wallet |
| back in your balance / free again                | yeniden kullanılabilir                                                |
| held                                             | bloke                                                                 |
| available, free balance                          | kullanılabilir (bakiye)                                               |
| decline                                          | reddet                                                                |
| expire, ends                                     | süresi dolar, bitiş                                                   |
| front desk                                       | resepsiyon (car rental: ofis)                                         |
| guest                                            | misafir (car rental: müşteri)                                         |
| guest wallet                                     | misafir cüzdanı                                                       |
| merchant                                         | işletme                                                               |
| passkey                                          | geçiş anahtarı                                                        |
| fingerprint                                      | parmak izi                                                            |
| proof                                            | işlem kanıtı                                                          |
| receipt                                          | makbuz                                                                |
| ledger (page)                                    | Defter                                                                |
| settlement                                       | hesaba aktarım                                                        |
| fee sponsor, sponsored                           | işlem ücretini Arrha karşılar                                         |
| address (Stellar)                                | adres                                                                 |
| beta code                                        | beta kodu                                                             |
| guided demo                                      | rehberli demo                                                         |
| smart account                                    | akıllı hesap                                                          |
| smart contract                                   | akıllı sözleşme                                                       |
| on chain                                         | zincir üzerinde                                                       |
| escrow                                           | emanet (escrow)                                                       |
| policy contract / factory                        | kural sözleşmesi (policy) / kurulum sözleşmesi (factory)              |
| seed phrase                                      | kurtarma kelimeleri                                                   |
| faucet                                           | test USDC servisi                                                     |
| ledger (on the chain)                            | ledger                                                                |
| confirmed (by the network)                       | doğrulandı; "onaylandı" is only for a person's approval               |
| testnet                                          | testnet (test ağı)                                                    |
| test USDC, Face ID, Arri, Arrha, Stellar         | unchanged                                                             |
| Secure the promise, not the money.               | Parayı değil, sözü güvenceye alın.                                    |
| Approve a limit once. Pay only for what you use. | Limiti bir kez onaylayın. Yalnızca kullandığınız kadar ödeyin.        |

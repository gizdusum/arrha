/**
 * What must be true of the holds (docs/monitoring-plan.md, H1 to H7). Pure: it gets what was read
 * from testnet and returns findings; it reads and sends nothing.
 */

const FLAGS = ["auth_required", "auth_revocable", "auth_immutable", "auth_clawback_enabled"];
/** Circle's testnet USDC issuer on 25 Dec 2026: it can freeze a holder, and cannot claw back. */
export const ISSUER_FLAGS = {
  auth_required: false,
  auth_revocable: true,
  auth_immutable: false,
  auth_clawback_enabled: false,
};

/** Smallest units to a readable amount. */
export function money(units) {
  const s = (units < 0n ? -units : units).toString().padStart(8, "0");
  const cents = s.slice(-7).replace(/0+$/, "").padEnd(2, "0");
  return `${units < 0n ? "-" : ""}${s.slice(0, -7)}.${cents}`;
}

/**
 * Whether the policy counts a hold as held at `ledger`: the same rule as `Hold::status` in
 * contracts/arrha-policy/src/storage.rs. Its last ledger (`valid_until`) still counts.
 */
export const isOpen = (hold, ledger) =>
  !hold.released && hold.captured < hold.authorized && hold.valid_until >= ledger;

/** `held_total` of the policy: what is left of the open holds in the account's list. */
export const heldTotal = (wallet) =>
  wallet.holdIds
    .map((id) => wallet.holds.get(id))
    .filter((h) => h !== undefined && isOpen(h, wallet.ledger))
    .reduce((sum, h) => sum + (h.authorized - h.captured), 0n);

const same = (list, value) => list.length === 1 && list[0] === value;

function judgeGuard(w, expected, bad) {
  const rule = w.rules.get(0);
  if (rule === undefined) bad("H4", `${w.account} has no rule 0`);
  else {
    if (rule.context !== "Default") bad("H4", `rule 0 of ${w.account} is not the default rule`);
    if (rule.validUntil !== null) bad("H4", `rule 0 of ${w.account} has an expiry`);
    if (rule.signers.length === 0) bad("H4", `rule 0 of ${w.account} has no signer`);
    if (!rule.policies.includes(expected.policy)) bad("H4", `rule 0 of ${w.account} has no guard`);
  }
  if (w.guard === null) bad("H4", `the policy has no guard record of ${w.account}`);
  else if (w.guard.rule_id !== 0 || w.guard.token !== expected.token)
    bad("H4", `the guard record of ${w.account} names another rule or token`);
}

function judgeRules(w, expected, bad) {
  for (const [id, rule] of w.rules) {
    if (id === 0) continue;
    const hold = w.holds.get(id);
    const at = `rule ${id} of ${w.account}`;
    if (hold === undefined) {
      bad("H4", `${at} is not a recorded hold`);
      continue;
    }
    // What `hold::install` asked for; nothing may change it while the hold is recorded.
    const intact =
      rule.context === `CallContract:${expected.token}` &&
      rule.validUntil === hold.valid_until &&
      same(rule.policies, expected.policy) &&
      same(rule.signers, `Delegated:${hold.merchant}`);
    if (!intact) bad("H4", `${at} is not what the hold needs`);
  }
  for (const [id, hold] of w.holds) {
    const at = `hold ${id} of ${w.account}`;
    if (hold.captured < 0n || hold.captured > hold.authorized)
      bad("H3", `${at}: ${money(hold.captured)} charged of ${money(hold.authorized)} approved`);
    if (!isOpen(hold, w.ledger)) continue;
    if (!w.rules.has(id)) bad("H4", `${at} is open but has no rule, so it cannot be charged`);
    if (!w.holdIds.includes(id)) bad("H4", `${at} is open but the guard does not count it`);
  }
}

/** The present state of one wallet: H1, H4, H6, H7 and the stored side of H3. */
export function judgeWallet(w, expected) {
  const findings = [];
  const warnings = [];
  const bad = (check, text) => findings.push({ check, text });
  if (w.wasm !== expected.walletWasm) bad("H6", `${w.account} runs other code than the wallet's`);
  judgeGuard(w, expected, bad);
  judgeRules(w, expected, bad);

  const held = heldTotal(w);
  const balance = w.balance?.amount ?? 0n;
  if (balance < held) {
    const text = `${w.account} has ${money(balance)} and holds ${money(held)}`;
    // Only a balance made while the issuer allowed clawback can be clawed back, and `clawedBack`
    // then has what the token's own events say was taken.
    if (balance + (w.clawedBack ?? 0n) >= held)
      warnings.push(`${text}: the token's issuer took ${money(w.clawedBack)} back`);
    else bad("H1", text);
  }
  if (held > 0n && w.balance?.authorized === false)
    bad("H7", `${w.account} is frozen by the token's issuer with ${money(held)} held`);
  return { findings, warnings, held };
}

/** The events of the kept window: H2, H3 and H5. `wallets` are the factory's, by address. */
export function judgeEvents(events, transfers, wallets) {
  const findings = [];
  const bad = (check, text) => findings.push({ check, text });
  const holds = new Map();
  const holdOf = (e) => {
    const key = `${e.account}:${e.body.rule_id}`;
    if (!holds.has(key)) holds.set(key, { created: null, captures: [] });
    return holds.get(key);
  };
  const own = events.filter((e) => wallets.has(e.account));
  for (const e of own) {
    if (e.name === "hold_created") holdOf(e).created = e;
    if (e.name === "hold_captured") holdOf(e).captures.push(e);
    if (e.name === "guard_removed") bad("H5", `${e.account} lost its guard (tx ${e.tx})`);
  }

  // Each transfer pays for one capture only: two equal captures in a transaction need two.
  const left = [...transfers];
  let captures = 0;
  let partly = 0;
  for (const [key, { created, captures: list }] of holds) {
    if (list.length === 0) continue;
    const [account, rule] = key.split(":");
    const at = `hold ${rule} of ${account}`;
    const stored = wallets.get(account).holds.get(Number(rule));
    const merchant = created?.merchant ?? stored?.merchant ?? list[0].merchant;
    // Without the approval or the record, the event itself says what was approved.
    const first = list[0].body;
    const approved =
      created?.body.amount ?? stored?.authorized ?? first.captured_total + first.remaining;
    const until = created?.body.valid_until ?? stored?.valid_until;
    if (until === undefined) partly += list.length;

    let sum = 0n;
    for (const c of list) {
      captures++;
      sum += c.body.amount;
      const i = left.findIndex(
        (t) =>
          t.tx === c.tx && t.from === account && t.to === c.merchant && t.amount === c.body.amount,
      );
      if (i < 0) bad("H2", `${at}: ${money(c.body.amount)} booked without a payment (tx ${c.tx})`);
      else left.splice(i, 1);
      if (c.merchant !== merchant) bad("H3", `${at} was charged by another merchant (tx ${c.tx})`);
      if (until !== undefined && c.ledger > until)
        bad("H3", `${at} was charged ${c.ledger - until} ledgers after its expiry (tx ${c.tx})`);
    }
    const most = list.reduce(
      (m, c) => (c.body.captured_total > m ? c.body.captured_total : m),
      sum,
    );
    if (most > approved) bad("H3", `${at}: ${money(most)} charged of ${money(approved)} approved`);
  }
  return { findings, captures, partly };
}

/** Code of the shared contracts: `found` and `expected` map a name to a wasm hash. */
export function judgeCode(found, expected) {
  return Object.entries(expected)
    .filter(([name, hash]) => found[name] !== hash)
    .map(([name]) => ({
      check: "H6",
      text: `the ${name} on testnet ${found[name] ? "runs other code than ours" : "is not there"}`,
    }));
}

export function judgeIssuer(flags) {
  const changed = FLAGS.filter((f) => flags?.[f] !== ISSUER_FLAGS[f]);
  if (changed.length === 0) return [];
  const text = changed.map((f) => `${f} is ${flags?.[f]}`).join(", ");
  return [{ check: "H7", text: `the USDC issuer changed its settings: ${text}` }];
}

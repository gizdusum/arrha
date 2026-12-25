//! What `deploy` does with the signers it is given. The factory itself refuses only an empty
//! list; every other limit is the wallet's own, so these tests run the real wallet wasm. A
//! refusal inside its constructor reaches the caller without its code, so each refused list has
//! a neighbour that differs in one thing and is deployed.
extern crate std;

use soroban_sdk::{
    contract, contractimpl, testutils::Address as _, vec, Address, Bytes, BytesN, Env, Vec,
};
use stellar_accounts::smart_account::Signer;

use super::{kit, F};

/// A verifier Arrha does not know. Only what a deployment asks of it.
#[contract]
struct ForeignVerifier;

#[contractimpl]
impl ForeignVerifier {
    pub fn batch_canonicalize_key(_e: Env, keys: Vec<Bytes>) -> Vec<Bytes> {
        keys
    }
}

impl F {
    fn some_signers(&self, n: u32) -> Vec<Signer> {
        let mut v = Vec::new(&self.e);
        for _ in 0..n {
            v.push_back(Signer::Delegated(Address::generate(&self.e)));
        }
        v
    }

    fn key(&self, verifier: &Address, byte: u8, len: usize) -> Signer {
        let data = Bytes::from_slice(&self.e, &std::vec![byte; len]);
        Signer::External(verifier.clone(), data)
    }

    fn foreign_verifier(&self) -> Address {
        self.e.register(ForeignVerifier, ())
    }

    fn deployed(&self, signers: &Vec<Signer>) -> Address {
        let account = self.client().deploy(&self.salt(), signers);
        assert!(self.client().is_arrha_account(&account));
        account
    }

    /// `deploy` fails, and the factory does not vouch for the address it would have used.
    fn refused(&self, signers: &Vec<Signer>) {
        let salt: BytesN<32> = self.salt();
        assert!(self.client().try_deploy(&salt, signers).is_err());
        let account = self.client().account_address(&salt, signers);
        assert!(!self.client().is_arrha_account(&account));
        assert!(!account.exists());
    }
}

#[test]
fn no_signers_refused_and_not_recorded() {
    let f = F::new();
    f.refused(&Vec::new(&f.e));
    f.deployed(&f.some_signers(1));
}

#[test]
fn duplicate_signers_refused() {
    let f = F::new();
    let one = Signer::Delegated(Address::generate(&f.e));
    f.refused(&vec![&f.e, one.clone(), one]);
    f.deployed(&f.some_signers(2));

    let v = f.foreign_verifier();
    f.refused(&vec![&f.e, f.key(&v, 1, 65), f.key(&v, 1, 65)]);
    f.deployed(&vec![&f.e, f.key(&v, 1, 65), f.key(&v, 2, 65)]);
}

#[test]
fn sixteen_signers_refused() {
    let f = F::new();
    f.deployed(&f.some_signers(15));
    f.refused(&f.some_signers(16));
}

#[test]
fn key_of_257_bytes_refused() {
    let f = F::new();
    let v = f.foreign_verifier();
    f.deployed(&vec![&f.e, f.key(&v, 1, 256)]);
    f.refused(&vec![&f.e, f.key(&v, 1, 257)]);
}

#[test]
fn verifier_that_is_not_a_contract_refused() {
    let f = F::new();
    f.refused(&vec![&f.e, f.key(&Address::generate(&f.e), 1, 65)]);
    f.deployed(&vec![&f.e, f.key(&f.foreign_verifier(), 1, 65)]);
}

/// Known behaviour, not a promise anyone should lean on: `is_arrha_account` vouches for the
/// wallet's code and its guard, not for the verifier its owner chose (docs/static-scan.md).
#[test]
fn known_behaviour_foreign_verifier_is_accepted_and_vouched_for() {
    let f = F::new();
    let account = f.deployed(&vec![&f.e, f.key(&f.foreign_verifier(), 1, 65)]);
    let guarded = arrha_policy::ArrhaPolicyClient::new(&f.e, &f.policy).guarded_token(&account);
    assert_eq!(guarded, Some(f.token.clone()));
}

#[test]
fn deploying_first_for_someone_else_gives_their_wallet() {
    let f = F::new();
    let salt = f.salt();
    let owner = Address::generate(&f.e);
    let signers = vec![&f.e, Signer::Delegated(owner.clone())];
    let expected = f.client().account_address(&salt, &signers);

    // Anyone can send it: no authorization is asked for.
    let account = f.client().deploy(&salt, &signers);
    assert!(f.e.auths().is_empty());
    assert_eq!(account, expected);
    let rule = kit::Client::new(&f.e, &account).get_context_rule(&0);
    assert_eq!(rule.signers, vec![&f.e, kit::Signer::Delegated(owner)]);
    assert_eq!(rule.policies, vec![&f.e, f.policy.clone()]);

    // The owner's own deployment then fails and changes nothing.
    assert!(f.client().try_deploy(&salt, &signers).is_err());
    assert!(f.client().is_arrha_account(&expected));

    // Any other list with the same salt lands somewhere else.
    let mut with_mine = signers.clone();
    with_mine.push_back(Signer::Delegated(Address::generate(&f.e)));
    for other in [f.some_signers(1), with_mine] {
        assert_ne!(f.client().deploy(&salt, &other), expected);
    }
}

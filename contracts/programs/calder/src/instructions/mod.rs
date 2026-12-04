pub mod admin;
pub mod apps;
pub mod claims;
pub mod council;
pub mod keeper;
pub mod perps;
pub mod pools;
pub mod relayers;

// Anchor's #[program] needs every accounts struct, and the client modules its derive generates
// next to it, at the crate root.
pub use admin::{feeds::*, pause::*, protocol::*, timelock::*, venues::*};
pub use apps::{markets::*, register::*, tags::*, update::*};
pub use claims::ClaimOrder;
pub use claims::{bind::*, redeem::*, sell::*};
pub use council::{cut::*, decide::*, post::*, void::*};
pub use keeper::{cap::*, dispute::*, liquidate::*, renew::*, resolve::*, settle::*, topup::*};
pub use perps::{adjust::*, bind::*, close::*, renew::*, update::*};
pub use perps::{Adjustment, BindApproval, PerpOrder, PositionSettings, SignerApproval};
pub use pools::{complete::*, deposit::*, withdraw::*};
pub use relayers::{bond::*, register::*};

use anchor_lang::prelude::*;
use anchor_lang::solana_program::hash::hash;
use anchor_lang::solana_program::sysvar::instructions::load_instruction_at_checked;
use anchor_lang::system_program::{self, Allocate, Assign, CreateAccount};
use anchor_spl::token::{self, Transfer};

use crate::constants::DOMAIN;
use crate::errors::CalderError;
use crate::math::relay::{is_valid_update, RelayerUpdate};
use crate::state::{App, AppAuthorization, EventMarket, Relayer, Vault, Venue};

const ED25519_PROGRAM_ID: Pubkey = pubkey!("Ed25519SigVerify111111111111111111111111111");
const SIGNATURE_OFFSETS_START: usize = 2;
const SIGNATURE_OFFSETS_SIZE: usize = 14;
const PUBKEY_SIZE: usize = 32;
/// An instruction index in the Ed25519 offsets that points at the Ed25519 instruction itself.
const THIS_INSTRUCTION: usize = u16::MAX as usize;

/// The bytes a signer signs for Calder: the network's domain, "/", the kind of message, then the
/// SHA-256 digest of the Borsh encoding of its fields, which keeps the Ed25519 instruction small
/// enough to share a transaction with the fields themselves.
pub fn signed_message<T: AnchorSerialize>(kind: &[u8], fields: &T) -> Result<Vec<u8>> {
    let mut encoded: Vec<u8> = Vec::new();
    fields.serialize(&mut encoded).map_err(|_| error!(CalderError::InvalidAmount))?;
    let mut message = Vec::with_capacity(DOMAIN.len() + 1 + kind.len() + 32);
    message.extend_from_slice(DOMAIN);
    message.push(b'/');
    message.extend_from_slice(kind);
    message.extend_from_slice(&hash(&encoded).to_bytes());
    Ok(message)
}

/// Field `field` of the `entry`th Ed25519SignatureOffsets in a precompile instruction's data.
fn offset_field(data: &[u8], entry: usize, field: usize) -> Option<usize> {
    let at = SIGNATURE_OFFSETS_START + entry * SIGNATURE_OFFSETS_SIZE + field * 2;
    data.get(at..at + 2).map(|bytes| usize::from(u16::from_le_bytes([bytes[0], bytes[1]])))
}

/// Whether one Ed25519 precompile instruction checked `signer`'s signature over exactly `message`,
/// with the signature, key and message all inside that instruction.
fn verifies(data: &[u8], signer: &Pubkey, message: &[u8]) -> bool {
    let entries = data.first().map_or(0, |count| usize::from(*count));
    (0..entries).any(|entry| {
        let field = |index| offset_field(data, entry, index);
        let (Some(signature_ix), Some(key_at), Some(key_ix), Some(message_at), Some(message_len), Some(message_ix)) =
            (field(1), field(2), field(3), field(4), field(5), field(6))
        else {
            return false;
        };
        signature_ix == THIS_INSTRUCTION
            && key_ix == THIS_INSTRUCTION
            && message_ix == THIS_INSTRUCTION
            && data.get(key_at..key_at + PUBKEY_SIZE) == Some(signer.as_ref())
            && data.get(message_at..message_at + message_len) == Some(message)
    })
}

/// Whether an Ed25519 precompile instruction in this transaction verified `signer`'s signature over
/// exactly `message`, read through the instructions sysvar (section 17.1). The runtime rejects the
/// whole transaction when any precompile signature fails, so finding the entry is enough.
pub fn ed25519_signed(instructions: &AccountInfo, signer: &Pubkey, message: &[u8]) -> bool {
    let mut index = 0;
    while let Ok(instruction) = load_instruction_at_checked(index, instructions) {
        if instruction.program_id == ED25519_PROGRAM_ID && verifies(&instruction.data, signer, message) {
            return true;
        }
        index += 1;
    }
    false
}

/// A message a backend signer must have signed for an action, and the last second it is valid.
pub struct SignedMessage {
    pub message: Vec<u8>,
    pub expires_at: i64,
}

/// Section 15: the app approves an action. A program-id app signs the call with its app address;
/// a backend-signer app signs `signed` with its signer key in an Ed25519 instruction of the same
/// transaction, used no later than its expiry (QuoteExpired otherwise). A missing or invalid
/// approval is Unauthorized.
pub fn require_app_approval(
    app: &App,
    app_address: Option<&AccountInfo>,
    instructions: &AccountInfo,
    signed: Option<SignedMessage>,
    now: i64,
) -> Result<()> {
    match app.authorization {
        AppAuthorization::Program(program) => {
            let signed_by_app =
                app_address.is_some_and(|address| address.is_signer && address.key() == App::app_address(&program));
            require!(signed_by_app, CalderError::Unauthorized);
        }
        AppAuthorization::Signer(key) => {
            let Some(approval) = signed else {
                return err!(CalderError::Unauthorized);
            };
            require!(now <= approval.expires_at, CalderError::QuoteExpired);
            require!(ed25519_signed(instructions, &key, &approval.message), CalderError::Unauthorized);
        }
    }
    Ok(())
}

/// The kind of message a relayer signs for an update (section 9.4).
pub const UPDATE_KIND: &[u8] = b"update";

/// A relayer's signed update for one venue market (sections 9.4 and 19): the venue's registry
/// name, the venue's market id, the depth-averaged bid and ask for `yes` in USDC per share at
/// PRICE_SCALE (an empty side signed as a bid of 0 or an ask of 1 USDC), the USDC of orders found
/// on each side up to the set depth, and the Unix second the venue's book was read. The relayer
/// signs `signed_message(UPDATE_KIND, &update)`, whose domain prefix names the network.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct SignedUpdate {
    pub venue: String,
    pub venue_market: String,
    pub bid: u64,
    pub ask: u64,
    pub bid_depth: u64,
    pub ask_depth: u64,
    pub read_at: i64,
}

/// Section 9.4: an update is valid for `market` when it names the market's source, its bid and ask
/// are in range, and an Ed25519 instruction in this transaction carries its signature by
/// `relayer`'s key, approved and not suspended (section 17.1). Anything else is SourceStale. The
/// update's time rules (its age, the forward rule, the move limit and the first price) are applied
/// by math::relay for trades and marks; markouts check it against their fill instead.
pub fn verified_update(
    market: &EventMarket,
    relayer: &Relayer,
    instructions: &AccountInfo,
    update: &SignedUpdate,
) -> Result<RelayerUpdate> {
    require!(relayer.valid(), CalderError::SourceStale);
    require!(
        update.venue.len() <= Venue::MAX_NAME_LEN && update.venue_market == market.venue_market,
        CalderError::SourceStale
    );
    let (venue, _) = Pubkey::find_program_address(&[Venue::SEED, update.venue.as_bytes()], &crate::ID);
    require_keys_eq!(venue, market.venue, CalderError::SourceStale);
    let relayed = RelayerUpdate {
        bid: update.bid,
        ask: update.ask,
        bid_depth: update.bid_depth,
        ask_depth: update.ask_depth,
        read_at: update.read_at,
        key: relayer.key,
    };
    require!(is_valid_update(&relayed), CalderError::SourceStale);
    let message = signed_message(UPDATE_KIND, update)?;
    require!(ed25519_signed(instructions, &relayer.key, &message), CalderError::SourceStale);
    Ok(relayed)
}

/// Reads an account the instruction couldn't type in its accounts struct, checking its owner and,
/// for program accounts, its discriminator.
pub fn load<T: AccountDeserialize + Owner>(account: &AccountInfo) -> Result<T> {
    require_keys_eq!(*account.owner, T::owner(), CalderError::InvalidAccount);
    let data = account.try_borrow_data()?;
    T::try_deserialize(&mut &data[..])
}

/// Writes back an account read with `load`.
pub fn store<T: AccountSerialize>(account: &AccountInfo, value: &T) -> Result<()> {
    let mut data = account.try_borrow_mut_data()?;
    let mut writer: &mut [u8] = &mut data[..];
    value.try_serialize(&mut writer)
}

/// Creates a program-derived account owned by `owner`, also when someone has already sent
/// lamports to its address.
pub fn create_pda<'info>(
    payer: &AccountInfo<'info>,
    system: &AccountInfo<'info>,
    account: &AccountInfo<'info>,
    space: usize,
    owner: &Pubkey,
    seeds: &[&[u8]],
) -> Result<()> {
    let rent = Rent::get()?.minimum_balance(space);
    let signer = &[seeds];
    let held = account.lamports();
    if held == 0 {
        let accounts = CreateAccount { from: payer.clone(), to: account.clone() };
        return system_program::create_account(
            CpiContext::new_with_signer(system.clone(), accounts, signer),
            rent,
            space as u64,
            owner,
        );
    }
    if rent > held {
        let accounts = system_program::Transfer { from: payer.clone(), to: account.clone() };
        system_program::transfer(CpiContext::new(system.clone(), accounts), rent - held)?;
    }
    let allocation = Allocate { account_to_allocate: account.clone() };
    system_program::allocate(CpiContext::new_with_signer(system.clone(), allocation, signer), space as u64)?;
    let assignment = Assign { account_to_assign: account.clone() };
    system_program::assign(CpiContext::new_with_signer(system.clone(), assignment, signer), owner)
}

/// Closes a program account, sending its rent to `destination`.
pub fn close_account<'info>(account: &AccountInfo<'info>, destination: &AccountInfo<'info>) -> Result<()> {
    let total = destination.lamports().checked_add(account.lamports()).ok_or(CalderError::MathOverflow)?;
    **destination.try_borrow_mut_lamports()? = total;
    **account.try_borrow_mut_lamports()? = 0;
    account.assign(&System::id());
    account.realloc(0, false)?;
    Ok(())
}

/// Pays USDC out of the vault's token account, signed by the vault account.
pub fn pay_from_vault<'info>(
    token_program: &AccountInfo<'info>,
    vault: &Account<'info, Vault>,
    vault_tokens: &AccountInfo<'info>,
    destination: &AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    let bump = [vault.bump];
    let seeds: &[&[u8]] = &[Vault::SEED, &bump];
    let accounts = Transfer { from: vault_tokens.clone(), to: destination.clone(), authority: vault.to_account_info() };
    token::transfer(CpiContext::new_with_signer(token_program.clone(), accounts, &[seeds]), amount)
}

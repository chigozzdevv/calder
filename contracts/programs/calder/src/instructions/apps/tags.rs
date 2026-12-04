use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as sysvar_instructions;

use crate::errors::CalderError;
use crate::events::TagsAdded;
use crate::instructions::{create_pda, ed25519_signed, load, signed_message, store};
use crate::math::add;
use crate::math::risk::GroupKey;
use crate::state::{EventMarket, Protocol, RiskGroup, SharedReserve};

/// The claim book groups an instruction touches (sections 8.6 and 9.3), passed as writable
/// remaining accounts in any order: the group of every key it names, every group those lead to
/// through `merged_into`, and, for a key whose group doesn't exist yet, its empty address.
pub(crate) struct Groups<'a, 'info> {
    accounts: &'a [AccountInfo<'info>],
    loaded: Vec<(usize, RiskGroup)>,
}

impl<'a, 'info> Groups<'a, 'info> {
    pub(crate) fn read(accounts: &'a [AccountInfo<'info>]) -> Result<Self> {
        let mut loaded: Vec<(usize, RiskGroup)> = Vec::with_capacity(accounts.len());
        for (index, account) in accounts.iter().enumerate() {
            if account.owner == &crate::ID {
                let group = load::<RiskGroup>(account)?;
                require!(loaded.iter().all(|(_, known)| known.key != group.key), CalderError::InvalidAccount);
                loaded.push((index, group));
            }
        }
        Ok(Self { accounts, loaded })
    }

    fn position(&self, key: GroupKey) -> Option<usize> {
        self.loaded.iter().position(|(_, group)| group.key == key)
    }

    fn index(&self, key: GroupKey) -> Result<usize> {
        self.position(key).ok_or_else(|| error!(CalderError::InvalidAccount))
    }

    /// Creates the group of `key` at its address among the passed accounts if it doesn't exist.
    pub(crate) fn ensure(&mut self, key: GroupKey, payer: &AccountInfo<'info>, system: &AccountInfo<'info>) -> Result<()> {
        if self.position(key).is_some() {
            return Ok(());
        }
        let (kind, id) = key.seeds();
        let (address, bump) = Pubkey::find_program_address(&[RiskGroup::SEED, &kind, &id], &crate::ID);
        let index = self.accounts.iter().position(|account| account.key() == address).ok_or(CalderError::InvalidAccount)?;
        let space = 8 + RiskGroup::INIT_SPACE;
        create_pda(payer, system, &self.accounts[index], space, &crate::ID, &[RiskGroup::SEED, &kind, &id, &[bump]])?;
        let group = RiskGroup { key, deviation: 0, units: 0, merged_into: None, lp_allocation: 0, bump };
        self.loaded.push((index, group));
        Ok(())
    }

    /// The group the group of `key` now belongs to, following `merged_into`.
    pub(crate) fn root_of(&self, key: GroupKey) -> Result<GroupKey> {
        let mut current = key;
        for _ in 0..=self.loaded.len() {
            match self.loaded[self.index(current)?].1.merged_into {
                Some(next) => current = next,
                None => return Ok(current),
            }
        }
        err!(CalderError::InvalidAccount)
    }

    /// Section 9.3: joins every group `keys` lead to into the one with the smallest key (an asset
    /// class sorts before every tag). Each merged group moves its deviation and units into it, the
    /// claim book's sums replace both, and every group on the way points straight at it. Two asset
    /// classes never merge, so a listing that would join them is refused.
    pub(crate) fn join(&mut self, keys: &[GroupKey], reserve: &mut SharedReserve) -> Result<GroupKey> {
        let mut roots: Vec<GroupKey> = Vec::with_capacity(keys.len());
        for key in keys {
            let root = self.root_of(*key)?;
            if !roots.contains(&root) {
                roots.push(root);
            }
        }
        require!(roots.iter().filter(|root| root.is_asset_class()).count() <= 1, CalderError::EventNotApproved);
        let target = roots.iter().copied().min().ok_or(CalderError::InvalidAmount)?;
        let target_index = self.index(target)?;
        for root in roots.iter().copied().filter(|root| *root != target) {
            let index = self.index(root)?;
            let (deviation, units) = (self.loaded[index].1.deviation, self.loaded[index].1.units);
            let before = self.loaded[target_index].1.deviation;
            let after = add(before, deviation)?;
            reserve.replace_group(target.is_asset_class(), before, after)?;
            reserve.replace_group(root.is_asset_class(), deviation, 0)?;
            let joined = &mut self.loaded[target_index].1;
            joined.deviation = after;
            joined.units = joined.units.checked_add(units).ok_or(CalderError::MathOverflow)?;
            let merged = &mut self.loaded[index].1;
            merged.deviation = 0;
            merged.units = 0;
            merged.merged_into = Some(target);
        }
        for key in keys {
            let mut current = *key;
            while current != target {
                let index = self.index(current)?;
                let next = self.loaded[index].1.merged_into.ok_or(CalderError::InvalidAccount)?;
                self.loaded[index].1.merged_into = Some(target);
                current = next;
            }
        }
        if roots.len() > 1 {
            reserve.refresh()?;
        }
        Ok(target)
    }

    pub(crate) fn group(&self, key: GroupKey) -> Result<&RiskGroup> {
        Ok(&self.loaded[self.index(key)?].1)
    }

    pub(crate) fn group_mut(&mut self, key: GroupKey) -> Result<&mut RiskGroup> {
        let index = self.index(key)?;
        Ok(&mut self.loaded[index].1)
    }

    pub(crate) fn save(&self) -> Result<()> {
        for (index, group) in &self.loaded {
            store(&self.accounts[*index], group)?;
        }
        Ok(())
    }
}

/// Correlation tags a listing adds: at least one, none zero or already on the market, and at most
/// eight on the market in all.
pub(crate) fn tags_valid(existing: &[[u8; 32]], added: &[[u8; 32]]) -> bool {
    !added.is_empty()
        && existing.len() + added.len() <= EventMarket::MAX_TAGS
        && added
            .iter()
            .enumerate()
            .all(|(index, tag)| *tag != [0u8; 32] && !existing.contains(tag) && !added[..index].contains(tag))
}

/// What the listing service signs to add tags to a listed event market (section 9.3). The signed
/// message is `signed_message(b"tags", &addition)`.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct TagAddition {
    pub market: Pubkey,
    pub tags: Vec<[u8; 32]>,
    /// The last Unix time the signature can be used.
    pub expires_at: i64,
}

#[derive(Accounts)]
pub struct AddTags<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [Protocol::SEED], bump = protocol.bump)]
    pub protocol: Account<'info, Protocol>,
    #[account(mut, seeds = [SharedReserve::SEED], bump = shared_reserve.bump)]
    pub shared_reserve: Box<Account<'info, SharedReserve>>,
    #[account(mut)]
    pub market: Box<Account<'info, EventMarket>>,
    /// CHECK: the instructions sysvar, read for the listing service's Ed25519 signature.
    #[account(address = sysvar_instructions::ID @ CalderError::InvalidAccount)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Section 9.3: adds correlation tags the listing service signed to a listed market. Tags are never
/// removed; the market's group and each new tag's group join into one, which lowers capacity.
/// Anyone can send a signed addition. The remaining accounts are the groups, as for `Groups`.
pub fn add_tags<'info>(ctx: Context<'_, '_, '_, 'info, AddTags<'info>>, addition: TagAddition) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let accounts = &mut *ctx.accounts;
    require_keys_eq!(addition.market, accounts.market.key(), CalderError::EventNotApproved);
    require!(now <= addition.expires_at, CalderError::EventNotApproved);
    require!(tags_valid(&accounts.market.tags, &addition.tags), CalderError::EventNotApproved);
    let message = signed_message(b"tags", &addition)?;
    require!(
        ed25519_signed(&accounts.instructions, &accounts.protocol.listing_signer, &message),
        CalderError::EventNotApproved
    );

    let payer = accounts.payer.to_account_info();
    let system = accounts.system_program.to_account_info();
    let mut groups = Groups::read(ctx.remaining_accounts)?;
    let mut keys: Vec<GroupKey> = addition.tags.iter().map(|tag| GroupKey::Tag(*tag)).collect();
    for key in &keys {
        groups.ensure(*key, &payer, &system)?;
    }
    keys.push(accounts.market.group);
    let group = groups.join(&keys, &mut accounts.shared_reserve)?;
    let lp_allocation = accounts.market.capacity.lp_allocation;
    for tag in &addition.tags {
        let tag_group = groups.group_mut(GroupKey::Tag(*tag))?;
        tag_group.lp_allocation = tag_group.lp_allocation.checked_add(lp_allocation).ok_or(CalderError::MathOverflow)?;
    }
    groups.save()?;

    let market = &mut accounts.market;
    market.tags.extend_from_slice(&addition.tags);
    market.group = group;
    emit!(TagsAdded { market: market.key(), tags: addition.tags });
    Ok(())
}

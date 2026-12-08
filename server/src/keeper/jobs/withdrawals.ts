import type { Program } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import type { AccountMeta, Connection } from "@solana/web3.js";
import { chainTime, pda } from "../../common/rpc.ts";

const MAX_REQUESTS = 8;
export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

type Queue = { head: { toNumber(): number }; nextId: { toNumber(): number } };
type Batch = { accounts: AccountMeta[]; create: TransactionInstruction[] };

// Pay into the owner's USDC account, opening one at the keeper's cost if the owner has none.
export async function usdcDestination(connection: Connection, payer: PublicKey, mint: PublicKey, owner: PublicKey) {
  const associated = PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID)[0];
  if (await connection.getAccountInfo(associated)) return { address: associated, create: null };
  const held = await connection.getTokenAccountsByOwner(owner, { mint });
  const [existing] = held.value;
  if (existing) return { address: existing.pubkey, create: null };
  const create = new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: associated, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
  return { address: associated, create };
}

// Pass each request PDA, then its owner and USDC account while it is still pending.
async function queueAccounts(program: Program<Calder>, pool: PublicKey, queue: Queue, usdcMint: PublicKey, now: number): Promise<Batch | null> {
  const { connection, publicKey: payer } = program.provider;
  const accounts: AccountMeta[] = [];
  const create: TransactionInstruction[] = [];
  let ready = false;
  for (let id = queue.head.toNumber(), taken = 0; id < queue.nextId.toNumber() && taken < MAX_REQUESTS; id++, taken++) {
    const index = Buffer.alloc(8);
    index.writeBigUInt64LE(BigInt(id));
    const address = pda(program.programId, "withdrawal", pool.toBuffer(), index);
    const request = await program.account.withdrawalRequest.fetchNullable(address);
    accounts.push({ pubkey: address, isSigner: false, isWritable: true });
    if (!request) {
      ready = true;
      continue;
    }
    if (now < request.readyAt.toNumber()) break;
    ready = true;
    const destination = await usdcDestination(connection, payer!, usdcMint, request.owner);
    if (destination.create) create.push(destination.create);
    accounts.push({ pubkey: request.owner, isSigner: false, isWritable: true },
      { pubkey: destination.address, isSigner: false, isWritable: true });
  }
  return ready ? { accounts, create } : null;
}

export async function completeWithdrawals(program: Program<Calder>, submit: boolean): Promise<void> {
  const id = program.programId;
  const now = await chainTime(program.provider.connection);
  const vaultAddress = pda(id, "vault");
  const vault = await program.account.vault.fetch(vaultAddress);
  const common = { vault: vaultAddress, sharedReserve: pda(id, "shared-reserve"), vaultTokens: vault.tokens, tokenProgram: TOKEN_PROGRAM_ID };
  const jobs: { label: string; batch: Batch | null; send: (batch: Batch) => Promise<string> }[] = [{
    label: "vault",
    batch: await queueAccounts(program, vaultAddress, vault.queue, vault.usdcMint, now),
    send: ({ accounts, create }) => program.methods.completeWithdrawals().accountsStrict({ ...common, shareMint: vault.shareMint, lockedShares: vault.lockedShares })
      .remainingAccounts(accounts).preInstructions(create).rpc(),
  }];
  for (const { publicKey, account } of await program.account.backing.all()) {
    jobs.push({
      label: `backing ${publicKey}`,
      batch: await queueAccounts(program, publicKey, account.queue, vault.usdcMint, now),
      send: ({ accounts, create }) => program.methods.completeBackingWithdrawals().accountsStrict({
        ...common, app: account.app, backing: publicKey, backingMint: account.mint, lockedBacking: account.lockedTokens,
      }).remainingAccounts(accounts).preInstructions(create).rpc(),
    });
  }
  for (const { label, batch, send } of jobs) {
    if (!batch) continue;
    if (!submit) {
      console.log(`${label} has withdrawals ready`);
      continue;
    }
    try {
      console.log(`${label} withdrawals completed ${await send(batch)}`);
    } catch (error) {
      console.error(`${label} withdrawals failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

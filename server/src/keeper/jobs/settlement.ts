import type { IdlTypes, Program } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import type { PublicKey } from "@solana/web3.js";
import type { Network } from "../../common/config.ts";
import { chainTime, pda } from "../../common/rpc.ts";

type GroupKey = IdlTypes<Calder>["groupKey"];

function groupAddress(programId: PublicKey, key: GroupKey): PublicKey {
  if (key.tag) return pda(programId, "group", Buffer.from([1]), Buffer.from(key.tag[0]));
  const classes = ["crypto", "metals", "fx", "equities"];
  const payload = Buffer.alloc(32);
  const index = classes.findIndex((name) => key.assetClass && name in key.assetClass[0]);
  if (index < 0) throw new Error("Unknown Calder asset class");
  payload[0] = index;
  return pda(programId, "group", Buffer.from([0]), payload);
}

async function riskGroups(program: Program<Calder>, roots: GroupKey[]) {
  const accounts = new Map<string, PublicKey>();
  for (let key of roots) {
    const visited = new Set<string>();
    while (true) {
      const pubkey = groupAddress(program.programId, key);
      const address = pubkey.toBase58();
      if (visited.has(address)) throw new Error("Cycle in Calder risk groups");
      if (accounts.has(address)) break;
      visited.add(address);
      accounts.set(address, pubkey);
      const group = await program.account.riskGroup.fetch(pubkey);
      if (!group.mergedInto) break;
      key = group.mergedInto;
    }
  }
  return [...accounts.values()].map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }));
}

export async function settleEvents(program: Program<Calder>, network: Network, submit: boolean): Promise<void> {
  const id = program.programId;
  const now = await chainTime(program.provider.connection);
  const disputeWindow = network === "mainnet" ? 86_400 : 1_800;
  for (const { publicKey, account } of await program.account.eventMarket.all()) {
    if (!account.phase.posted || !account.posted || now < account.posted.postedAt.toNumber() + disputeWindow) continue;
    try {
      if (!submit) {
        console.log(`${publicKey} challenge window elapsed`);
        continue;
      }
      const groups = await riskGroups(program, [account.group, ...account.tags.map((tag) => ({ tag: [tag] } as GroupKey))]);
      const signature = await program.methods.settleEventMarket().accountsStrict({
        market: publicKey, app: account.app, backing: pda(id, "backing", account.app.toBuffer()),
        vault: pda(id, "vault"), sharedReserve: pda(id, "shared-reserve"),
      }).remainingAccounts(groups).rpc();
      console.log(`${publicKey} settled ${signature}`);
    } catch (error) {
      console.error(`${publicKey} ${error instanceof Error ? error.message : String(error)}`);
      if (process.argv.includes("--once")) throw error;
    }
  }
}

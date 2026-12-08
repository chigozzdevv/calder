import type { Program } from "@coral-xyz/anchor";
import type { Calder } from "@calder/bindings";
import type { Network } from "../../common/config.ts";
import { chainTime, pda } from "../../common/rpc.ts";
import { marketGroups } from "../groups.ts";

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
      const groups = await marketGroups(program, account);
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
